// lib/import/project-requests.ts — setup requests (migration 20260130, project_import_requests; server only).
// A PDF brochure / rate card or a layout / price-sheet picture is not read when the workspace sends it: it waits in
// Console → Import requests. Production X staff run the reader (AI first, the local reader for text PDFs), send the
// draft back, and the workspace reviews, edits and confirms it in Import inventory (project_import_commit closes the
// request in the same transaction). CSV / Excel never come here: they stay self-serve (no AI).
// Staff see only a request's file and draft, only while it is open; the file is deleted when the request closes.
import type { SupabaseClient } from '@supabase/supabase-js'
import { DraftSchema, type Draft } from '@/lib/import/project-draft'
import { IMPORT_LIMITS, classifyImportFile, sha256Hex } from '@/lib/import/project-files'
import { readPdfText } from '@/lib/import/project-pdf'
import { extractProjectFile, takeImportUpload } from '@/lib/import/project-extract'

type Db = SupabaseClient

export const REQUEST_BUCKET = 'project-import-requests'
export const REQUEST_STATUSES = ['pending_review', 'processing', 'ready_for_client', 'imported', 'rejected', 'cancelled'] as const
export type RequestStatus = (typeof REQUEST_STATUSES)[number]
export const OPEN_STATUSES: readonly RequestStatus[] = ['pending_review', 'processing', 'ready_for_client']
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  pending_review: 'Waiting for Production X', processing: 'Being prepared', ready_for_client: 'Ready for your review',
  imported: 'Imported', rejected: 'Returned', cancelled: 'Cancelled',
}
/** Staff wording in the console. */
export const REQUEST_STATUS_STAFF: Record<RequestStatus, string> = {
  pending_review: 'New', processing: 'Draft prepared', ready_for_client: 'Sent to client', imported: 'Imported', rejected: 'Rejected', cancelled: 'Cancelled',
}

export interface ImportRequest {
  id: string; org_id: string; project_id: string | null; file_kind: 'pdf' | 'png' | 'jpeg'; file_name: string; file_bytes: number
  file_sha256: string; storage_path: string | null; note: string | null; status: RequestStatus; draft: unknown; draft_source: 'ai' | 'local' | null
  provider: string | null; staff_message: string | null; submitted_by: string | null; handled_by: string | null; batch_id: string | null
  created_at: string; updated_at: string; sent_at: string | null; closed_at: string | null
}
export const REQUEST_COLUMNS = 'id, org_id, project_id, file_kind, file_name, file_bytes, file_sha256, storage_path, note, status, draft, draft_source, provider, staff_message, submitted_by, handled_by, batch_id, created_at, updated_at, sent_at, closed_at'
export const REQUEST_LIST_COLUMNS = 'id, org_id, project_id, file_kind, file_name, file_bytes, note, status, draft_source, staff_message, created_at, updated_at, sent_at, closed_at'

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

async function audit(db: Db, row: { org_id: string; actor_kind: 'member' | 'platform'; actor_profile_id?: string | null; actor_label?: string | null; action: string; target_id: string; metadata: Record<string, unknown> }) {
  await db.from('org_audit_logs').insert({ target_type: 'project_import_request', ...row }).then(() => undefined, () => undefined)
}

async function dropFile(db: Db, path: string | null) {
  if (path) await db.storage.from(REQUEST_BUCKET).remove([path]).then(() => undefined, () => undefined)
}

/** The workspace sends a PDF or picture it put in the hand-over area. Checked (type, size, pages) but not read. */
export async function submitImportRequest(db: Db, args: { orgId: string; profileId: string; path: string; fileName: string; projectId: string | null; note: string | null }):
  Promise<{ ok: true; id: string } | Fail> {
  const bytes = await takeImportUpload(db, args.orgId, args.path)
  if (!bytes) return fail(400, 'The upload was not received, or the file is over 15 MB. Please choose the file again.')
  const c = classifyImportFile(bytes, args.fileName)
  if (!c.ok) return fail(415, c.error)
  if (c.kind === 'csv' || c.kind === 'xlsx') return fail(400, 'CSV and Excel sheets are imported straight away — choose the file again on the Import inventory page.')
  if (c.kind === 'pdf') {
    const pdf = await readPdfText(bytes)
    if (!pdf.ok) return fail(pdf.tooManyPages ? 413 : 422, pdf.error)
  }
  if (args.projectId) {
    const { data: p } = await db.from('projects').select('id').eq('org_id', args.orgId).eq('id', args.projectId).maybeSingle()
    if (!p) return fail(404, 'That project is not in this workspace.')
    const { data: open } = await db.from('project_import_requests').select('id').eq('project_id', args.projectId).in('status', [...OPEN_STATUSES]).limit(1).maybeSingle()
    if (open) return fail(409, 'This project already has a setup request in progress. Wait for it, or cancel it first.')
  }
  const id = crypto.randomUUID()
  const path = `${args.orgId}/${id}`
  const { error: upErr } = await db.storage.from(REQUEST_BUCKET).upload(path, bytes, { contentType: c.kind === 'pdf' ? 'application/pdf' : `image/${c.kind}`, upsert: false })
  if (upErr) return fail(500, 'The file could not be saved. Please try again.')
  const { error } = await db.from('project_import_requests').insert({
    id, org_id: args.orgId, project_id: args.projectId, file_kind: c.kind, file_name: args.fileName.slice(0, 255), file_bytes: bytes.length,
    file_sha256: await sha256Hex(bytes), storage_path: path, note: args.note?.trim().slice(0, 1000) || null, submitted_by: args.profileId,
  })
  if (error) {
    await dropFile(db, path)
    const m = error.message.match(/project import:\s*(.+)$/i)
    if (m) return fail(409, m[1].charAt(0).toUpperCase() + m[1].slice(1) + '.')
    if (/uq_project_import_requests_open_project|duplicate key/i.test(error.message)) return fail(409, 'This project already has a setup request in progress.')
    return fail(500, 'The request could not be sent. Please try again.')
  }
  await audit(db, { org_id: args.orgId, actor_kind: 'member', actor_profile_id: args.profileId, action: 'project.import_requested', target_id: id, metadata: { file_kind: c.kind, project_id: args.projectId } })
  return { ok: true, id }
}

export interface RequestListRow { id: string; project_id: string | null; file_name: string; file_kind: 'pdf' | 'png' | 'jpeg'; status: RequestStatus; note: string | null; staff_message: string | null; created_at: string }
/** The workspace's latest requests (no drafts, no file paths). */
export async function listRequests(db: Db, orgId: string, limit = 20): Promise<RequestListRow[]> {
  const { data } = await db.from('project_import_requests').select(REQUEST_LIST_COLUMNS).eq('org_id', orgId).order('created_at', { ascending: false }).limit(limit)
  return (data ?? []) as RequestListRow[]
}

/** Requests waiting for Production X (console badge). */
export async function countNewImportRequests(db: unknown): Promise<number> {
  const { count } = await (db as Db).from('project_import_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending_review')
  return count ?? 0
}

/** Console queue: every request in the given statuses, oldest first, with workspace and project names. */
export async function staffQueue(db: Db, statuses: readonly RequestStatus[]) {
  const { data } = await db.from('project_import_requests').select(REQUEST_LIST_COLUMNS).in('status', [...statuses]).order('created_at', { ascending: true }).limit(200)
  const rows = (data ?? []) as (RequestListRow & { org_id: string; updated_at: string; sent_at: string | null; closed_at: string | null; file_bytes: number; draft_source: string | null })[]
  const orgIds = [...new Set(rows.map((r) => r.org_id))]
  const projectIds = [...new Set(rows.map((r) => r.project_id).filter((x): x is string => !!x))]
  const [{ data: orgs }, { data: projects }] = await Promise.all([
    orgIds.length ? db.from('organisations').select('id, name').in('id', orgIds) : Promise.resolve({ data: [] }),
    projectIds.length ? db.from('projects').select('id, name').in('id', projectIds) : Promise.resolve({ data: [] }),
  ])
  const orgName = new Map(((orgs ?? []) as { id: string; name: string }[]).map((o) => [o.id, o.name]))
  const projectName = new Map(((projects ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]))
  return rows.map((r) => ({ ...r, orgName: orgName.get(r.org_id) ?? 'Workspace', projectName: r.project_id ? projectName.get(r.project_id) ?? 'Project' : 'New project' }))
}

export async function getRequest(db: Db, id: string, orgId?: string): Promise<ImportRequest | null> {
  let q = db.from('project_import_requests').select(REQUEST_COLUMNS).eq('id', id)
  if (orgId) q = q.eq('org_id', orgId)
  const { data } = await q.maybeSingle()
  return (data as ImportRequest | null) ?? null
}

/** The draft of a request waiting for the workspace, checked again. */
export function requestDraft(r: ImportRequest): Draft | null {
  if (r.status !== 'ready_for_client') return null
  const d = DraftSchema.safeParse(r.draft)
  return d.success ? d.data : null
}

/** The workspace's own actions: cancel an open request, or send a prepared draft back with a note. */
export async function memberRequestAction(db: Db, args: { orgId: string; profileId: string; id: string; action: 'cancel' | 'changes'; note: string | null }):
  Promise<{ ok: true } | Fail> {
  const r = await getRequest(db, args.id, args.orgId)
  if (!r) return fail(404, 'Request not found.')
  if (args.action === 'cancel') {
    if (!OPEN_STATUSES.includes(r.status)) return fail(409, 'This request is already closed.')
    const { error } = await db.from('project_import_requests').update({ status: 'cancelled', closed_at: new Date().toISOString(), storage_path: null }).eq('id', r.id).eq('status', r.status)
    if (error) return fail(409, 'The request changed meanwhile — reload the page.')
    await dropFile(db, r.storage_path)
  } else {
    if (r.status !== 'ready_for_client') return fail(409, 'Only a draft that is ready for your review can be sent back.')
    if (!args.note?.trim()) return fail(400, 'Say what should change.')
    const { error } = await db.from('project_import_requests').update({ status: 'pending_review', note: args.note.trim().slice(0, 1000), sent_at: null }).eq('id', r.id).eq('status', 'ready_for_client')
    if (error) return fail(409, 'The request changed meanwhile — reload the page.')
  }
  await audit(db, { org_id: args.orgId, actor_kind: 'member', actor_profile_id: args.profileId, action: args.action === 'cancel' ? 'project.import_request_cancelled' : 'project.import_request_changes', target_id: r.id, metadata: {} })
  return { ok: true }
}

/** After the workspace confirmed (the request is already 'imported'): delete the file. */
export async function closeImportedRequest(db: Db, orgId: string, id: string) {
  const r = await getRequest(db, id, orgId)
  if (!r || r.status !== 'imported' || !r.storage_path) return
  await db.from('project_import_requests').update({ storage_path: null }).eq('id', r.id)
  await dropFile(db, r.storage_path)
}

// ── Production X (console) ──────────────────────────────────────────────────────────────────────────────────────

/** A short-lived link to the sent file, for staff, while the request is open. */
export async function requestFileUrl(db: Db, r: ImportRequest): Promise<string | null> {
  if (!r.storage_path || !OPEN_STATUSES.includes(r.status)) return null
  const { data } = await db.storage.from(REQUEST_BUCKET).createSignedUrl(r.storage_path, 600)
  return data?.signedUrl ?? null
}

/** Run Rio's reader on the request's file (AI first; the local reader for text PDFs). Stores the draft, sends nothing. */
export async function runRequestReader(db: Db, id: string, staffUserId: string): Promise<{ ok: true; draft: Draft; provider: string | null } | Fail> {
  const r = await getRequest(db, id)
  if (!r) return fail(404, 'Request not found.')
  if (r.status !== 'pending_review' && r.status !== 'processing') return fail(409, 'Only a new request, or one being prepared, can be read.')
  if (!r.storage_path) return fail(410, 'The file is no longer stored.')
  const { data: blob } = await db.storage.from(REQUEST_BUCKET).download(r.storage_path)
  if (!blob) return fail(500, 'The file could not be opened.')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const x = await extractProjectFile(db, { orgId: r.org_id, profileId: null, bytes, fileName: r.file_name })
  if (!x.ok) return fail(x.status, x.error)
  const source = x.draft.source === 'local' ? 'local' : 'ai'
  const { error } = await db.from('project_import_requests').update({
    status: 'processing', draft: { ...x.draft, source }, draft_source: source, provider: x.provider?.slice(0, 40) ?? null, handled_by: staffUserId,
  }).eq('id', r.id).in('status', ['pending_review', 'processing'])
  if (error) return fail(409, 'The request changed meanwhile — reload the page.')
  return { ok: true, draft: x.draft, provider: x.provider }
}

/** Staff decisions: send the prepared draft to the workspace, or return the request with a reason. */
export async function staffRequestAction(db: Db, args: { id: string; staffUserId: string; staffLabel: string; action: 'send' | 'reject'; message: string | null }):
  Promise<{ ok: true; orgId: string } | Fail> {
  const r = await getRequest(db, args.id)
  if (!r) return fail(404, 'Request not found.')
  const message = args.message?.trim().slice(0, 1000) || null
  if (args.action === 'send') {
    if (r.status !== 'processing' || !r.draft) return fail(409, 'Run the reader first; only a prepared draft can be sent.')
    const d = DraftSchema.safeParse(r.draft)
    if (!d.success || d.data.units.length === 0) return fail(422, 'The draft has no units to send.')
    const { error } = await db.from('project_import_requests').update({ status: 'ready_for_client', staff_message: message, sent_at: new Date().toISOString(), handled_by: args.staffUserId })
      .eq('id', r.id).eq('status', 'processing')
    if (error) return fail(409, 'The request changed meanwhile — reload the page.')
  } else {
    if (!OPEN_STATUSES.includes(r.status)) return fail(409, 'This request is already closed.')
    if (!message) return fail(400, 'Tell the workspace why (it is shown to them).')
    const { error } = await db.from('project_import_requests').update({ status: 'rejected', staff_message: message, closed_at: new Date().toISOString(), storage_path: null, handled_by: args.staffUserId })
      .eq('id', r.id).eq('status', r.status)
    if (error) return fail(409, 'The request changed meanwhile — reload the page.')
    await dropFile(db, r.storage_path)
  }
  await audit(db, { org_id: r.org_id, actor_kind: 'platform', actor_label: `Production X · ${args.staffLabel}`.slice(0, 120), action: args.action === 'send' ? 'project.import_request_sent' : 'project.import_request_rejected', target_id: r.id, metadata: {} })
  return { ok: true, orgId: r.org_id }
}

export const REQUEST_FILE_LIMITS = { pdfBytes: IMPORT_LIMITS.pdfBytes, imageBytes: IMPORT_LIMITS.imageBytes, pdfPages: IMPORT_LIMITS.pdfPages }
