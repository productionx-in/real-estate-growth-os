// lib/dal/site-content.ts — Console → Website content (migration 20260127). Reads for Platform Owner, platform
// admins, sales managers and auditors; writes (save draft, discard, publish, restore) for Platform Owner and platform
// admins only. The role is checked here again (the route checks it and MFA first); every content is validated by
// lib/site-content/schema.ts before it is stored, and every write is in platform_audit_logs.
import { can, type Actor, type Db, type Result } from '@/lib/platform/portal'
import { PAGE_KEYS, toggledSections, validateContent, type PageKey, type Problem } from '@/lib/site-content/schema'

const fail = (error: string, status = 400, problems?: Problem[]): Result<never> & { problems?: Problem[] } => ({ success: false, error, status, ...(problems ? { problems } : {}) })
// target_entity_id is the version row (a uuid, as the audit table requires); the page is in metadata.
async function audit(db: Db, actor: Actor, action: string, page: PageKey, versionId: string, metadata: Record<string, unknown> = {}) {
  const { error } = await db.from('platform_audit_logs').insert({ actor_user_id: actor.userId, actor_role: actor.role, action, target_entity_type: 'site_content', target_entity_id: versionId, metadata: { page, ...metadata } })
  if (error) throw new Error(`audit failed: ${error.message}`)
}

export interface ContentVersion {
  id: string; version: number; status: 'draft' | 'published' | 'superseded'; changeNote: string | null; restoredFrom: number | null
  createdBy: string | null; createdAt: string; updatedAt: string; publishedBy: string | null; publishedAt: string | null
}
export interface PageState { page: PageKey; published: ContentVersion | null; draft: ContentVersion | null }

type Row = Record<string, unknown>
const COLS = 'id, page_key, version_number, status, change_note, restored_from, created_by, created_at, updated_at, published_by, published_at'
const toVersion = (r: Row, names: Map<string, string>): ContentVersion => ({
  id: String(r.id), version: Number(r.version_number), status: r.status as ContentVersion['status'], changeNote: (r.change_note as string) ?? null,
  restoredFrom: (r.restored_from as number) ?? null, createdBy: r.created_by ? names.get(String(r.created_by)) ?? 'Staff member' : null,
  createdAt: String(r.created_at), updatedAt: String(r.updated_at), publishedBy: r.published_by ? names.get(String(r.published_by)) ?? 'Staff member' : null,
  publishedAt: (r.published_at as string) ?? null,
})
async function staffNames(db: Db, ids: unknown[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean).map(String))]
  if (!uniq.length) return new Map()
  const { data } = await db.from('profiles').select('auth_user_id, full_name').in('auth_user_id', uniq)
  return new Map(((data ?? []) as Row[]).map((p) => [String(p.auth_user_id), String(p.full_name ?? 'Staff member')]))
}

/** Every page with its published and draft versions (the overview). */
export async function listPages(db: Db, actor: Actor): Promise<PageState[] | null> {
  if (!can(actor.role, 'siteContentView')) return null
  const { data, error } = await db.from('site_content_versions').select(COLS).in('status', ['draft', 'published'])
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as Row[]
  const names = await staffNames(db, rows.flatMap((r) => [r.created_by, r.published_by]))
  return PAGE_KEYS.map((page) => {
    const find = (s: string) => rows.find((r) => r.page_key === page && r.status === s)
    const p = find('published'), d = find('draft')
    return { page, published: p ? toVersion(p, names) : null, draft: d ? toVersion(d, names) : null }
  })
}

/** One page for the editor: the content to edit (draft, else published), and its history. */
export async function getPage(db: Db, actor: Actor, page: PageKey) {
  if (!can(actor.role, 'siteContentView')) return null
  const { data, error } = await db.from('site_content_versions').select(`${COLS}, content`).eq('page_key', page).order('version_number', { ascending: false }).limit(50)
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as Row[]
  const names = await staffNames(db, rows.flatMap((r) => [r.created_by, r.published_by]))
  const draft = rows.find((r) => r.status === 'draft'), published = rows.find((r) => r.status === 'published')
  return {
    page, draft: draft ? toVersion(draft, names) : null, published: published ? toVersion(published, names) : null,
    draftContent: draft?.content ?? null, publishedContent: published?.content ?? null,
    history: rows.filter((r) => r.status !== 'draft').map((r) => toVersion(r, names)),
  }
}

async function currentContent(db: Db, page: PageKey, status: 'draft' | 'published') {
  const { data } = await db.from('site_content_versions').select('content').eq('page_key', page).eq('status', status).maybeSingle()
  return (data as Row | null)?.content ?? null
}

export async function saveDraft(db: Db, actor: Actor, page: PageKey, content: unknown, note: string | null) {
  if (!can(actor.role, 'siteContent')) return fail('Only the Platform Owner and platform admins can edit website content.', 403)
  const v = validateContent(page, content)
  if (!v.ok) return fail(v.problems[0].message, 422, v.problems)
  const before = (await currentContent(db, page, 'draft')) ?? (await currentContent(db, page, 'published'))
  const { data, error } = await db.rpc('site_content_save_draft', { p_page: page, p_content: v.content, p_note: note ?? '', p_actor: actor.userId })
  if (error) return fail(error.message, 500)
  await audit(db, actor, 'site_content.draft_saved', page, String(data), { note })
  const toggled = toggledSections(before, v.content)
  if (toggled.length) await audit(db, actor, 'site_content.section_toggled', page, String(data), { sections: toggled })
  return { success: true as const, data: { id: String(data) } }
}

export async function discardDraft(db: Db, actor: Actor, page: PageKey) {
  if (!can(actor.role, 'siteContent')) return fail('Only the Platform Owner and platform admins can edit website content.', 403)
  const { data: gone, error } = await db.from('site_content_versions').delete().eq('page_key', page).eq('status', 'draft').select('id')
  if (error) return fail(error.message, 500)
  const id = ((gone ?? []) as Row[])[0]?.id
  if (id) await audit(db, actor, 'site_content.draft_discarded', page, String(id))
  return { success: true as const, data: null }
}

export async function publish(db: Db, actor: Actor, page: PageKey, draftId: string | null) {
  if (!can(actor.role, 'siteContent')) return fail('Only the Platform Owner and platform admins can publish website content.', 403)
  // Re-check the draft as stored: the rules may have changed since it was saved (a claim switched off, for example).
  const stored = await currentContent(db, page, 'draft')
  if (stored == null) return fail('There is no draft to publish. Save your changes first.', 409)
  const v = validateContent(page, stored)
  if (!v.ok) return fail(v.problems[0].message, 422, v.problems)
  const { data, error } = await db.rpc('site_content_publish', { p_page: page, p_actor: actor.userId, p_draft: draftId })
  if (error) return fail(/draft changed/.test(error.message) ? 'Someone else changed this draft. Reload to see their version.' : error.message, /draft changed/.test(error.message) ? 409 : 500)
  const { data: row } = await db.from('site_content_versions').select('version_number').eq('id', data).maybeSingle()
  await audit(db, actor, 'site_content.published', page, String(data), { version: (row as Row | null)?.version_number ?? null })
  return { success: true as const, data: { id: String(data) } }
}

export async function rollback(db: Db, actor: Actor, page: PageKey, version: number, note: string | null) {
  if (!can(actor.role, 'siteContent')) return fail('Only the Platform Owner and platform admins can restore website content.', 403)
  const { data: old } = await db.from('site_content_versions').select('content, status').eq('page_key', page).eq('version_number', version).maybeSingle()
  if (!old || (old as Row).status === 'draft') return fail('That version does not exist.', 404)
  const v = validateContent(page, (old as Row).content)
  if (!v.ok) return fail(`Version ${version} can't be restored: ${v.problems[0].message}`, 422, v.problems)
  const { data, error } = await db.rpc('site_content_rollback', { p_page: page, p_version: version, p_actor: actor.userId, p_note: note ?? '' })
  if (error) return fail(error.message, 500)
  await audit(db, actor, 'site_content.rolled_back', page, String(data), { restored_version: version, note })
  return { success: true as const, data: { id: String(data) } }
}
