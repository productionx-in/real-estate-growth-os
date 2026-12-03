// lib/dal/workspace-export.ts — builds the owner's workspace backup (lib/export/workspace.ts) and stores it in the
// private workspace-exports bucket (20260123) at <org_id>/backup.zip, returning a 10-minute signed link. Server
// only; the route checks the owner, rate-limits and audits first. Every read is scoped by organisation.
import { createServiceClient } from '@/lib/supabase/server'
import { EXPORT_TABLES, MAX_ROWS_PER_TABLE, readme, stripSecrets, toCsv } from '@/lib/export/workspace'
import { zipFiles, type ZipEntry } from '@/lib/export/zip'
import { formatIstTime } from '@/lib/reports/range'

// Some exported tables are newer than the generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any; storage: any }
const PAGE = 1000
const LEAD_CHUNK = 200
export const EXPORT_BUCKET = 'workspace-exports'
export const SIGNED_SECONDS = 600

async function readAll(db: Db, table: string, orgId: string): Promise<{ rows: Record<string, unknown>[] | null; capped: boolean }> {
  const rows: Record<string, unknown>[] = []
  for (let offset = 0; offset < MAX_ROWS_PER_TABLE; offset += PAGE) {
    const { data, error } = await db.from(table).select('*').eq('org_id', orgId).order('id', { ascending: true }).range(offset, offset + PAGE - 1)
    if (error) {
      // Tables without an id column: read in one ordered pass by created_at instead.
      if (offset === 0 && /column .*id.* does not exist/i.test(error.message ?? '')) return readAllUnordered(db, table, orgId)
      return { rows: offset === 0 ? null : rows, capped: false }
    }
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return { rows, capped: false }
  }
  return { rows, capped: true }
}

async function readAllUnordered(db: Db, table: string, orgId: string) {
  const { data, error } = await db.from(table).select('*').eq('org_id', orgId).limit(MAX_ROWS_PER_TABLE)
  return { rows: error ? null : (data ?? []) as Record<string, unknown>[], capped: (data?.length ?? 0) >= MAX_ROWS_PER_TABLE }
}

async function readByLead(db: Db, table: string, leadIds: string[]) {
  const rows: Record<string, unknown>[] = []
  for (let i = 0; i < leadIds.length && rows.length < MAX_ROWS_PER_TABLE; i += LEAD_CHUNK) {
    const part = leadIds.slice(i, i + LEAD_CHUNK)
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await db.from(table).select('*').in('lead_id', part).order('id', { ascending: true }).range(offset, offset + PAGE - 1)
      if (error) return { rows: i === 0 ? null : rows, capped: false }
      rows.push(...(data ?? []))
      if (!data || data.length < PAGE) break
    }
  }
  return { rows: rows.slice(0, MAX_ROWS_PER_TABLE), capped: rows.length >= MAX_ROWS_PER_TABLE }
}

export interface ExportResult { url: string; bytes: number; counts: { file: string; label: string; rows: number | null; capped?: boolean }[] }

export async function buildWorkspaceBackup(orgId: string, now = new Date()): Promise<ExportResult | { error: string }> {
  const db = createServiceClient() as unknown as Db
  const { data: org } = await db.from('organisations').select('name').eq('id', orgId).maybeSingle()
  const entries: ZipEntry[] = []
  const counts: ExportResult['counts'] = []
  let leadIds: string[] = []
  for (const t of EXPORT_TABLES) {
    const got = t.via === 'lead' ? await readByLead(db, t.table, leadIds) : await readAll(db, t.table, orgId)
    if (t.table === 'leads_all' && got.rows) leadIds = got.rows.map((r) => r.id as string)
    if (!got.rows) { counts.push({ file: t.file, label: t.label, rows: null }); continue }
    const rows = stripSecrets(got.rows)
    entries.push({ name: `${t.file}.csv`, data: toCsv(rows) }, { name: `${t.file}.json`, data: JSON.stringify(rows, null, 1) })
    counts.push({ file: t.file, label: t.label, rows: rows.length, capped: got.capped })
  }
  // Members: names, e-mails and roles (no sign-in data).
  const { data: members } = await db.from('org_members').select('role, status, created_at, profile:profiles!org_members_profile_id_fkey(full_name, email, phone)').eq('org_id', orgId)
  const people = ((members ?? []) as { role: string; status: string; created_at: string; profile: { full_name?: string; email?: string; phone?: string } | null }[])
    .map((m) => ({ name: m.profile?.full_name ?? '', email: m.profile?.email ?? '', phone: m.profile?.phone ?? '', role: m.role, status: m.status, joined: m.created_at }))
  entries.push({ name: 'members.csv', data: toCsv(people) }, { name: 'members.json', data: JSON.stringify(people, null, 1) })
  counts.push({ file: 'members', label: 'Team members and roles', rows: people.length })
  entries.unshift({ name: 'README.txt', data: readme({ org: org?.name ?? 'Workspace', generatedAt: formatIstTime(now), counts }) })

  const zip = zipFiles(entries, now)
  const path = `${orgId}/backup.zip`
  const { error: upErr } = await db.storage.from(EXPORT_BUCKET).upload(path, zip, { contentType: 'application/zip', upsert: true })
  if (upErr) return { error: 'Could not store the backup.' }
  const { data: signed } = await db.storage.from(EXPORT_BUCKET).createSignedUrl(path, SIGNED_SECONDS, { download: `workspace-backup-${now.toISOString().slice(0, 10)}.zip` })
  if (!signed?.signedUrl) return { error: 'Could not create the download link.' }
  return { url: signed.signedUrl, bytes: zip.length, counts }
}
