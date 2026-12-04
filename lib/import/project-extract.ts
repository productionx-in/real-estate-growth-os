// lib/import/project-extract.ts — turns one file into a project + inventory draft (server only). Writes nothing but
// the 24-hour draft cache. Sheets are read for the workspace straight away; PDFs and pictures only when Production X
// runs the reader on a setup request (lib/import/project-requests.ts) — never directly from the workspace. Order: check the bytes → sheets are read locally (no AI) → a PDF or image
// already read in the last 24 hours comes from the cache (no AI, not counted) → the daily AI limit → the AI reader →
// if every provider is down: the local reader for text PDFs, a clear message for pictures and scans.
import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import { readDelimitedText, readWorkbook, type Sheet } from '@/lib/import/smart'
import { DraftSchema, FACINGS, UNIT_STATUSES, aliasKey, type Draft } from '@/lib/import/project-draft'
import { IMPORT_LIMITS, classifyImportFile, sha256Hex, type ImportFileKind } from '@/lib/import/project-files'
import { readPdfText } from '@/lib/import/project-pdf'
import { draftFromPdfText, draftFromSheet, noLearned, UNIT_FIELDS, type Learned, type UnitField } from '@/lib/import/project-local'
import { extractWithAi } from '@/lib/import/project-ai'

// The new tables (migration 20260130) are not in the generated types yet.
type Db = SupabaseClient
export interface SheetView { name: string; headers: string[]; rows: string[][] }
export type ExtractResult =
  | { ok: true; kind: ImportFileKind; sha256: string; draft: Draft; cached: boolean; provider: string | null; sheet: SheetView | null; fields: (UnitField | null)[] | null; unknown: { facing: string[]; status: string[] }; learned?: Learned }
  | { ok: false; status: number; error: string; code: 'file' | 'pages' | 'limit' | 'unavailable' | 'unreadable' }

const DAY_MS = 24 * 60 * 60 * 1000

export async function loadLearned(db: Db, orgId: string): Promise<Learned> {
  const { data } = await db.from('project_import_aliases').select('kind, alias_key, value').eq('org_id', orgId).limit(500)
  const l = noLearned()
  for (const r of (data ?? []) as { kind: keyof Learned; alias_key: string; value: string }[]) if (l[r.kind]) l[r.kind][r.alias_key] = r.value
  return l
}

/** Remember what a person confirmed: column titles → fields, and unrecognised facing / status words → values. */
export async function saveLearned(db: Db, orgId: string, profileId: string, learn: { column?: Record<string, string>; facing?: Record<string, string>; status?: Record<string, string> }) {
  const ok: Record<string, readonly string[]> = { column: UNIT_FIELDS, facing: FACINGS, status: UNIT_STATUSES }
  const rows = (Object.keys(ok) as ('column' | 'facing' | 'status')[]).flatMap((kind) =>
    Object.entries(learn[kind] ?? {}).slice(0, 60).flatMap(([raw, value]) => {
      const key = aliasKey(raw)
      return key && ok[kind].includes(value) ? [{ org_id: orgId, kind, alias_key: key, value, updated_by: profileId, updated_at: new Date().toISOString() }] : []
    }))
  if (rows.length) await db.from('project_import_aliases').upsert(rows, { onConflict: 'org_id,kind,alias_key' })
}

function pickSheet(sheets: Sheet[], learned: Learned) {
  let best: ReturnType<typeof draftFromSheet> & { sheet: Sheet } | null = null
  for (const s of sheets) {
    const r = { ...draftFromSheet(s, learned), sheet: s }
    const score = (r.fields.includes('code') ? 1000 : 0) + r.draft.units.length
    const bestScore = best ? (best.fields.includes('code') ? 1000 : 0) + best.draft.units.length : -1
    if (score > bestScore) best = r
  }
  return best
}

export async function extractProjectFile(db: Db, args: { orgId: string; profileId: string | null; bytes: Uint8Array; fileName: string }): Promise<ExtractResult> {
  const { orgId, profileId, bytes, fileName } = args
  const c = classifyImportFile(bytes, fileName)
  if (!c.ok) return { ok: false, status: 415, error: c.error, code: 'file' }
  const kind = c.kind
  const sha256 = await sha256Hex(bytes)
  const learned = await loadLearned(db, orgId)
  const none = { facing: [], status: [] }

  // Sheets: always local, never AI.
  if (kind === 'csv' || kind === 'xlsx') {
    let sheets: Sheet[]
    try { sheets = kind === 'csv' ? readDelimitedText(new TextDecoder('utf-8').decode(bytes)) : readWorkbook(bytes) } catch { return { ok: false, status: 422, error: 'This spreadsheet could not be opened. Save it again as .xlsx or .csv.', code: 'file' } }
    const best = pickSheet(sheets, learned)
    if (!best || best.sheet.rows.length === 0) return { ok: false, status: 422, error: 'This spreadsheet has no rows to import.', code: 'unreadable' }
    if (best.sheet.rows.length > IMPORT_LIMITS.sheetRows) return { ok: false, status: 413, error: `This sheet has ${best.sheet.rows.length.toLocaleString('en-IN')} rows; import at most ${IMPORT_LIMITS.sheetRows.toLocaleString('en-IN')} at a time.`, code: 'file' }
    return { ok: true, kind, sha256, draft: best.draft, cached: false, provider: null, sheet: { name: best.sheet.name, headers: best.sheet.headers, rows: best.sheet.rows }, fields: best.fields, unknown: best.unknown, learned }
  }

  // Same file in the last 24 hours: the stored draft, free.
  const since = new Date(Date.now() - DAY_MS).toISOString()
  const { data: hit } = await db.from('project_import_extractions').select('draft, provider').eq('org_id', orgId).eq('file_sha256', sha256).gte('created_at', since).order('created_at', { ascending: false }).limit(1).maybeSingle()
  const cached = hit ? DraftSchema.safeParse((hit as { draft: unknown }).draft) : null
  if (cached?.success) return { ok: true, kind, sha256, draft: cached.data, cached: true, provider: (hit as { provider: string | null }).provider, sheet: null, fields: null, unknown: none }

  let pdf: Awaited<ReturnType<typeof readPdfText>> | null = null
  if (kind === 'pdf') {
    pdf = await readPdfText(bytes)
    if (!pdf.ok) return { ok: false, status: pdf.tooManyPages ? 413 : 422, error: pdf.error, code: pdf.tooManyPages ? 'pages' : 'file' }
  }
  const textPdf = pdf?.ok && !pdf.scanned ? pdf : null
  const local = (note?: string): ExtractResult => {
    const draft = draftFromPdfText(textPdf!.lines, learned)
    if (note) draft.notes.unshift(note)
    return { ok: true, kind, sha256, draft, cached: false, provider: null, sheet: null, fields: null, unknown: none }
  }

  const { count } = await db.from('project_import_extractions').select('id', { count: 'exact', head: true }).eq('org_id', orgId).eq('source', 'ai').gte('created_at', since)
  if ((count ?? 0) >= IMPORT_LIMITS.aiPerDay) {
    if (textPdf) return local(`Your workspace has used today’s ${IMPORT_LIMITS.aiPerDay} AI reads, so this PDF was read locally.`)
    return { ok: false, status: 429, error: `Your workspace has used today’s ${IMPORT_LIMITS.aiPerDay} AI reads. Try again tomorrow, or upload the price list as CSV or Excel (no limit).`, code: 'limit' }
  }

  let attachment
  if (kind === 'pdf') attachment = { mime: 'application/pdf' as const, base64: Buffer.from(bytes).toString('base64'), filename: fileName }
  else {
    let img: Buffer
    try {
      img = await sharp(bytes, { limitInputPixels: 120_000_000 }).rotate()
        .resize({ width: IMPORT_LIMITS.imageLongEdge, height: IMPORT_LIMITS.imageLongEdge, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 85 }).toBuffer()
    } catch { return { ok: false, status: 422, error: 'This image could not be opened. Take a new screenshot and upload it as PNG or JPG.', code: 'file' } }
    attachment = { mime: 'image/jpeg' as const, base64: img.toString('base64'), filename: fileName }
  }

  const ai = await extractWithAi(attachment, learned)
  if (ai.ok && (ai.draft.units.length > 0 || ai.draft.project.name)) {
    await db.from('project_import_extractions').delete().lt('created_at', since)
    await db.from('project_import_extractions').insert({ org_id: orgId, file_sha256: sha256, file_kind: kind, source: 'ai', provider: ai.provider.slice(0, 40), draft: ai.draft, created_by: profileId })
    return { ok: true, kind, sha256, draft: ai.draft, cached: false, provider: ai.provider, sheet: null, fields: null, unknown: none }
  }
  if (textPdf) return local()
  if (!ai.ok && ai.reason !== 'unreadable') {
    return { ok: false, status: 503, error: 'Rio’s AI reader is unavailable right now, and this file is a picture or scanned PDF, which needs it. Try again in a few minutes — or upload the price list as CSV or Excel, which works without AI.', code: 'unavailable' }
  }
  return { ok: false, status: 422, error: 'Rio couldn’t find a project or units in this file. Try a clearer image or the price-list pages, or upload the inventory as CSV or Excel.', code: 'unreadable' }
}

// ── The hand-over bucket (files up to 15 MB; request bodies are capped at 4.5 MB on the host) ──────────────────

export const IMPORT_BUCKET = 'project-import-tmp'
const HOUR_MS = 60 * 60 * 1000

/** A one-time signed URL for the browser to put the file at `${orgId}/${random}`. Sweeps this workspace's left-overs. */
export async function startImportUpload(db: Db, orgId: string): Promise<{ path: string; token: string } | null> {
  const bucket = db.storage.from(IMPORT_BUCKET)
  const { data: old } = await bucket.list(orgId, { limit: 100 })
  const stale = (old ?? []).filter((o) => o.created_at && Date.now() - new Date(o.created_at).getTime() > HOUR_MS).map((o) => `${orgId}/${o.name}`)
  if (stale.length) await bucket.remove(stale)
  const path = `${orgId}/${crypto.randomUUID()}`
  const { data, error } = await bucket.createSignedUploadUrl(path)
  return error || !data ? null : { path, token: data.token }
}

/** Downloads the uploaded file and deletes it at once (before it is read). Only this workspace's folder. */
export async function takeImportUpload(db: Db, orgId: string, path: string): Promise<Uint8Array | null> {
  if (!new RegExp(`^${orgId}/[0-9a-f-]{36}$`).test(path)) return null
  const bucket = db.storage.from(IMPORT_BUCKET)
  const { data } = await bucket.download(path)
  await bucket.remove([path])
  if (!data) return null
  const bytes = new Uint8Array(await data.arrayBuffer())
  return bytes.length > IMPORT_LIMITS.sheetBytes ? null : bytes
}
