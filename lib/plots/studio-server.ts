// lib/plots/studio-server.ts — what the Console Studio does to a customer's map (migration 20260138; server only).
// Every function here is called from a staff route that has already checked CAN.plotMapSetup with MFA; the database
// re-checks that staff may draw on the version (plot_map_staff_may_draw) and every lifecycle step's order.
//   * importToDraft     — Blender JSON or named-SVG outlines onto a draft (manual fallback; Rio not needed).
//   * versionQa         — Rio QA Check + link counts (never unit numbers).
//   * setBackdrop       — a rendered 3D / 2D image shown 1:1 behind the outlines (PNG/JPG/WebP ≤ 15 MB → PNG).
//   * createFixDraft / publishFix — correct a live map without taking it down.
//   * layoutLifecycle   — pause, resume, archive (soft delete), restore.
//   * generateMasterplan — the clean masterplan base layer drawn from the outlines (Rio universal P3).
//   * versionMeasurements / setScale — printed and measured plot sizes; the 1-edge scale (20260145). Inventory: counts only.
// The workspace hears about lifecycle changes and published fixes in-app and by e-mail (announce(): deduped, fail-safe).
import crypto from 'node:crypto'
import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import { PLOT_MAP_BUCKET } from '@/lib/plots/files'
import { matchShapes } from '@/lib/plots/match'
import { announce } from '@/lib/notifications/announce'
import { BACKDROP_LIMITS, ImportError, backdropFits, mergeImport, parseBlenderJson, parseSvgImport, studioQa, type DraftShape, type StudioQa } from '@/lib/plots/studio'
import type { Pt } from '@/lib/plots/geometry'
import { masterplanSvg, MASTERPLAN_MIN_PLOTS } from '@/lib/plots/masterplan'
import { cleanAttrs, cleanMeasure, measuredSqft, reconcile, scaleFromEdge, type LengthUnit, type MapScale, type SheetUnit } from '@/lib/plots/measure'

type Db = SupabaseClient
type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

interface VersionRow { id: string; org_id: string; project_id: string; layout_id: string; status: string; render_status: string; image_path: string; thumb_path: string; image_width: number | null; image_height: number | null; backdrop_path: string | null }
const VCOLS = 'id, org_id, project_id, layout_id, status, render_status, image_path, thumb_path, image_width, image_height, backdrop_path'

async function version(db: Db, orgId: string, versionId: string): Promise<VersionRow | null> {
  const { data } = await db.from('plot_map_versions').select(VCOLS).eq('org_id', orgId).eq('id', versionId).maybeSingle()
  return (data as VersionRow | null) ?? null
}
async function mayDraw(db: Db, v: VersionRow): Promise<boolean> {
  const { data } = await db.rpc('plot_map_staff_may_draw', { p_project: v.project_id, p_version: v.id })
  return data === true
}
const editable = (v: VersionRow) => v.status === 'draft' || v.status === 'rejected'

function saveError(message: string): Fail {
  if (/has not allowed/.test(message)) return fail(403, 'Staff may not draw on this version (no open request, fix ticket or workspace permission).')
  if (/not active/.test(message)) return fail(403, 'The Interactive Plot Map add-on is not active for this project.')
  if (/only a draft/.test(message)) return fail(409, 'Only a draft version can be edited.')
  return fail(500, 'Could not save the plots.')
}

// ── Import (manual fallback) ──────────────────────────────────────────────────────────────────────────────────

export async function importToDraft(db: Db, a: { orgId: string; versionId: string; staffProfileId: string | null; format: 'blender_json' | 'svg'; text: string; mode: 'replace' | 'merge' }):
  Promise<{ ok: true; imported: number; added: number; updated: number; removed: number; skipped: { label: string; reason: string }[]; qa: StudioQa } | Fail> {
  const v = await version(db, a.orgId, a.versionId)
  if (!v) return fail(404, 'Version not found.')
  if (!editable(v)) return fail(409, 'Only a draft version can be edited.')
  if (!(await mayDraw(db, v))) return fail(403, 'Staff may not draw on this version (no open request, fix ticket or workspace permission).')
  let parsed
  try { parsed = a.format === 'blender_json' ? parseBlenderJson(a.text) : parseSvgImport(a.text) } catch (e) {
    return fail(422, e instanceof ImportError ? e.message : 'The file could not be read.')
  }
  const { data: rows } = await db.from('plot_map_shapes').select('id, label, kind, points').eq('version_id', v.id).limit(2000)
  const merged = mergeImport((rows ?? []) as DraftShape[], parsed.shapes, a.mode)
  if (merged.shapes.length > 2000) return fail(422, 'A map can have at most 2000 plots.')
  const payload = merged.shapes.map((s) => ({ id: s.id ?? null, label: s.label, kind: s.kind, points: s.points }))
  const { error } = await db.rpc('save_plot_map_shapes_as_staff', { p_org: a.orgId, p_version: v.id, p_actor: a.staffProfileId, p_shapes: payload })
  if (error) return /plot_map_shapes_label|duplicate key/.test(error.message) ? fail(409, 'Two plots ended up with the same number. Check the file.') : saveError(error.message)
  return { ok: true, imported: parsed.shapes.length, added: merged.added, updated: merged.updated, removed: merged.removed, skipped: parsed.skipped, qa: studioQa(merged.shapes) }
}

// ── QA + auto-link counts ─────────────────────────────────────────────────────────────────────────────────────

/** Rio QA Check on a version, plus how many plots are linked and how many more the plot numbers would link
 *  ("12", "N12", "P-12", "111/A"). The workspace confirms each link when it approves; staff only see counts. */
export async function versionQa(db: Db, orgId: string, versionId: string): Promise<StudioQa | null> {
  const v = await version(db, orgId, versionId)
  if (!v) return null
  const [{ data: shapes }, { data: units }] = await Promise.all([
    db.from('plot_map_shapes').select('label, points, unit_id').eq('version_id', v.id).limit(2000),
    db.from('inventory_items').select('id, unit_number').eq('org_id', orgId).eq('project_id', v.project_id).limit(10_000),
  ])
  const list = (shapes ?? []) as { label: string; points: Pt[]; unit_id: string | null }[]
  const linkedUnits = new Set(list.map((s) => s.unit_id).filter(Boolean))
  const open = list.filter((s) => !s.unit_id)
  const m = matchShapes(open.map((s) => s.label), ((units ?? []) as { id: string; unit_number: string }[]).filter((u) => !linkedUnits.has(u.id)))
  return studioQa(list, { linked: list.length - open.length, matchable: m.links.length, unmatched: m.unmatchedShapes.length })
}

// ── Tower floor-plan binding (20260140) ───────────────────────────────────────────────────────────────────────

export interface FloorBindingInput { orgId: string; versionId: string; viewType: 'masterplan' | 'tower_floor_plan'; towerName?: string | null; floorFrom?: number | null; floorTo?: number | null }

/** Mark a draft as a tower's typical floor plan bound to floors from..to (or back to a masterplan). */
export async function setFloorBinding(db: Db, a: FloorBindingInput): Promise<{ ok: true; viewType: string } | Fail> {
  const v = await version(db, a.orgId, a.versionId)
  if (!v) return fail(404, 'Version not found.')
  if (!editable(v)) return fail(409, 'The tower and floors change only on a draft. Make a fix draft first.')
  if (!(await mayDraw(db, v))) return fail(403, 'Staff may not work on this version.')
  const plan = a.viewType === 'tower_floor_plan'
  const tower = plan ? (a.towerName ?? '').trim() : ''
  if (plan && (!tower || tower.length > 60)) return fail(422, 'Name the tower (up to 60 characters).')
  if (plan && (a.floorFrom == null || a.floorTo == null || a.floorFrom > a.floorTo || a.floorFrom < -5 || a.floorTo > 300)) return fail(422, 'Give the floors as from–to, lowest first (for example 2 to 14).')
  const { error } = await db.from('plot_map_versions').update(plan
    ? { view_type: 'tower_floor_plan', tower_name: tower, floor_from: a.floorFrom, floor_to: a.floorTo }
    : { view_type: 'masterplan', tower_name: null, floor_from: null, floor_to: null }).eq('id', v.id)
  if (error) return fail(409, 'Could not save the tower and floors.')
  return { ok: true, viewType: plan ? 'tower_floor_plan' : 'masterplan' }
}

// ── Backdrop ──────────────────────────────────────────────────────────────────────────────────────────────────

export async function setBackdrop(db: Db, a: { orgId: string; versionId: string; bytes: Uint8Array | null }): Promise<{ ok: true; backdrop: boolean } | Fail> {
  const v = await version(db, a.orgId, a.versionId)
  if (!v) return fail(404, 'Version not found.')
  if (!editable(v)) return fail(409, 'The backdrop changes only on a draft. Make a fix draft first.')
  if (!(await mayDraw(db, v))) return fail(403, 'Staff may not work on this version.')
  if (!a.bytes) {
    const path = v.image_path.replace(/page\.png$/, 'backdrop.png'), store = db.storage.from(PLOT_MAP_BUCKET)
    const { error } = await db.from('plot_map_versions').update({ backdrop_path: null }).eq('id', v.id)
    if (error) return fail(409, 'Could not remove the backdrop.')
    await store.remove([path]).then(() => undefined, () => undefined)
    return { ok: true, backdrop: false }
  }
  if (a.bytes.length > BACKDROP_LIMITS.bytes) return fail(413, 'The backdrop is larger than 15 MB.')
  let png: Buffer
  try {
    const img = sharp(a.bytes, { limitInputPixels: 20_000 * 20_000 }).rotate()
    const meta = await img.metadata()
    if (!meta.format || !['png', 'jpeg', 'webp'].includes(meta.format) || !meta.width || !meta.height) return fail(415, 'Use a PNG, JPG or WebP image.')
    const page = { width: v.image_width ?? 0, height: v.image_height ?? 0 }
    const w = meta.orientation && meta.orientation >= 5 ? meta.height : meta.width, h = meta.orientation && meta.orientation >= 5 ? meta.width : meta.height
    if (!page.width || !backdropFits(page, { width: w, height: h })) return fail(422, `The backdrop must have the page’s shape (${page.width} × ${page.height}, within 2%). Render it from the same top view.`)
    png = await img.resize({ width: page.width, height: page.height, fit: 'fill' }).png({ compressionLevel: 9 }).toBuffer()
  } catch {
    return fail(415, 'The image could not be read. Use a PNG, JPG or WebP image.')
  }
  return storeBackdrop(db, v, png)
}

async function storeBackdrop(db: Db, v: VersionRow, png: Buffer): Promise<{ ok: true; backdrop: true } | Fail> {
  const path = v.image_path.replace(/page\.png$/, 'backdrop.png')
  const up = await db.storage.from(PLOT_MAP_BUCKET).upload(path, png, { contentType: 'image/png', upsert: true })
  if (up.error) return fail(500, 'The backdrop could not be stored. Try again.')
  const { error } = await db.from('plot_map_versions').update({ backdrop_path: path }).eq('id', v.id).eq('org_id', v.org_id).in('status', ['draft', 'rejected'])
  if (error) return fail(409, 'Could not attach the backdrop.')
  return { ok: true, backdrop: true }
}

/** The clean masterplan (Rio universal P3): drawn from this draft's outlines, road widths and scale, stored as its
 *  backdrop. Same rules as an uploaded backdrop: staff, draft only, may-draw checked; buyers see it under the colours. */
export async function generateMasterplan(db: Db, a: { orgId: string; versionId: string }): Promise<{ ok: true; backdrop: true; plots: number } | Fail> {
  const v = await version(db, a.orgId, a.versionId)
  if (!v || !v.image_width || !v.image_height) return fail(404, 'Version not found.')
  if (!editable(v)) return fail(409, 'The backdrop changes only on a draft. Make a fix draft first.')
  if (!(await mayDraw(db, v))) return fail(403, 'Staff may not work on this version.')
  const page = { width: v.image_width, height: v.image_height }
  const [{ data: shapes }, { data: m }] = await Promise.all([
    db.from('plot_map_shapes').select('label, points').eq('org_id', a.orgId).eq('version_id', v.id).limit(2000),
    db.from('plot_map_versions').select('measure').eq('id', v.id).maybeSingle(),
  ])
  const plots = ((shapes ?? []) as { label: string; points: Pt[] }[])
  const measure = cleanMeasure((m as { measure?: unknown } | null)?.measure, page)
  const svg = masterplanSvg({ ...page, plots, roads: measure.roads, scale: measure.scale ?? null })
  if (!svg) return fail(422, `Draw or extract at least ${MASTERPLAN_MIN_PLOTS} plots first.`)
  let png: Buffer
  try { png = await sharp(Buffer.from(svg), { limitInputPixels: 20_000 * 20_000 }).png({ compressionLevel: 9 }).toBuffer() } catch { return fail(500, 'The masterplan could not be drawn.') }
  const r = await storeBackdrop(db, v, png)
  return r.ok ? { ...r, plots: plots.length } : r
}

// ── Fix drafts ────────────────────────────────────────────────────────────────────────────────────────────────

/** Copy the live version (image, outlines, confirmed links) into a new draft for a live-map ticket. */
export async function createFixDraft(db: Db, a: { ticketId: string; staffProfileId: string | null }): Promise<{ ok: true; orgId: string; projectId: string; versionId: string } | Fail> {
  const { data: t } = await db.from('plot_map_support_tickets').select('id, org_id, project_id, layout_id, kind, status, version_id').eq('id', a.ticketId).maybeSingle()
  if (!t) return fail(404, 'Ticket not found.')
  if (t.kind === 'removal') return fail(409, 'A removal request is answered by archiving the map, not with a fix draft.')
  if (t.status !== 'open' && t.status !== 'in_progress') return fail(409, 'This ticket is closed.')
  if (t.version_id) {
    const { data: cur } = await db.from('plot_map_versions').select('status').eq('id', t.version_id).maybeSingle()
    if (cur && ['draft', 'rejected', 'in_review', 'approved'].includes(cur.status)) return { ok: true, orgId: t.org_id, projectId: t.project_id, versionId: t.version_id }
  }
  const { data: l } = await db.from('plot_layouts').select('status, published_version_id').eq('id', t.layout_id).maybeSingle()
  if (!l?.published_version_id || !['published', 'paused'].includes(l.status)) return fail(409, 'This map has no live version to fix.')
  const src = await version(db, t.org_id, l.published_version_id)
  if (!src) return fail(409, 'This map has no live version to fix.')

  const id = crypto.randomUUID()
  const base = `org/${t.org_id}/project/${t.project_id}/versions/${id}`
  const page = `${base}/page.png`, thumb = `${base}/thumb.png`, backdrop = src.backdrop_path ? `${base}/backdrop.png` : null
  const store = db.storage.from(PLOT_MAP_BUCKET)
  const copies = await Promise.all([store.copy(src.image_path, page), store.copy(src.thumb_path, thumb), ...(backdrop ? [store.copy(src.backdrop_path!, backdrop)] : [])])
  const cleanup = () => store.remove([page, thumb, ...(backdrop ? [backdrop] : [])]).then(() => undefined, () => undefined)
  if (copies.some((c) => c.error)) { await cleanup(); return fail(500, 'The live map’s image could not be copied. Try again.') }
  const { data, error } = await db.rpc('plot_map_create_fix_draft', {
    p_org: t.org_id, p_ticket: t.id, p_actor: a.staffProfileId, p_version: id, p_image_path: page, p_thumb_path: thumb, p_backdrop_path: backdrop,
  })
  if (error) { await cleanup(); return fail(/not active/.test(error.message) ? 403 : 409, /not active/.test(error.message) ? 'The Interactive Plot Map add-on is not active for this project.' : 'Could not make the fix draft. Reload and try again.') }
  if (data !== id) await cleanup() // another staff member made one meanwhile
  return { ok: true, orgId: t.org_id, projectId: t.project_id, versionId: String(data) }
}

async function mapNames(db: Db, layoutId: string) {
  const { data } = await db.from('plot_layouts').select('id, name, org_id, project_id, project:projects(name)').eq('id', layoutId).maybeSingle()
  const d = data as { name: string; org_id: string; project_id: string; project: { name: string } | null } | null
  return d ? { orgId: d.org_id, projectId: d.project_id, mapName: d.name, projectName: d.project?.name ?? 'Project' } : null
}

function tell(client: Db, n: { orgId: string; projectId: string; mapName: string; projectName: string }, event: 'paused' | 'resumed' | 'archived' | 'restored' | 'fix_published', key: string, reason: string | null) {
  const path = (slug: string) => `/${slug}/projects/${n.projectId}/map`
  const title = { paused: `Plot map paused: ${n.mapName}`, resumed: `Plot map live again: ${n.mapName}`, archived: `Plot map archived: ${n.mapName}`, restored: `Plot map restored: ${n.mapName}`, fix_published: `Plot map corrected: ${n.mapName}` }[event]
  const body = reason ?? { paused: 'Public, partner and quote links show nothing until it is resumed.', resumed: 'The same public link works again.', archived: 'Nothing is deleted; it can be restored in one step.', restored: 'Plots, links and the public link are back.', fix_published: 'The fix you asked for is live.' }[event]
  return announce({
    orgId: n.orgId, to: 'admins', key,
    notification: { type: 'account', title, body, path },
    email: { kind: 'plot_map_update', args: (orgName, slug) => ({ orgName, projectName: n.projectName, mapName: n.mapName, event, reason, urlPath: path(slug) }) },
  }, client as never)
}

export async function publishFix(client: Db, a: { ticketId: string; staffProfileId: string | null; reply: string | null }): Promise<{ ok: true; orgId: string; versionId: string } | Fail> {
  const { data: t } = await client.from('plot_map_support_tickets').select('id, org_id, layout_id, status, version_id').eq('id', a.ticketId).maybeSingle()
  if (!t) return fail(404, 'Ticket not found.')
  if (t.status !== 'in_progress' || !t.version_id) return fail(409, 'Make a fix draft first.')
  const reply = a.reply?.trim().slice(0, 1000) || null
  const { data, error } = await client.rpc('plot_map_publish_fix', { p_org: t.org_id, p_ticket: t.id, p_actor: a.staffProfileId, p_reply: reply })
  if (error) {
    const m = error.message
    if (/draw at least one plot/.test(m)) return fail(422, 'The fix draft has no plots.')
    if (/restore it first/.test(m)) return fail(409, 'The map is archived. Restore it before publishing a fix.')
    if (/not active/.test(m)) return fail(403, 'The Interactive Plot Map add-on is not active for this project.')
    return fail(409, 'Could not publish the fix. Reload and try again.')
  }
  const n = await mapNames(client, t.layout_id)
  if (n) await tell(client, n, 'fix_published', `plot_map_fix:${t.id}`, reply)
  return { ok: true, orgId: t.org_id, versionId: String(data) }
}

export const LIFECYCLE_ACTIONS = ['pause', 'resume', 'archive', 'restore'] as const
export type LifecycleAction = (typeof LIFECYCLE_ACTIONS)[number]
const EVENT: Record<LifecycleAction, 'paused' | 'resumed' | 'archived' | 'restored'> = { pause: 'paused', resume: 'resumed', archive: 'archived', restore: 'restored' }

export async function layoutLifecycle(client: Db, a: { layoutId: string; staffProfileId: string | null; action: LifecycleAction; reason: string | null; ticketId?: string | null }):
  Promise<{ ok: true; orgId: string; status: string } | Fail> {
  const n = await mapNames(client, a.layoutId)
  if (!n) return fail(404, 'Map not found.')
  const reason = a.reason?.trim().slice(0, 300) || null
  if ((a.action === 'pause' || a.action === 'archive') && !reason) return fail(400, 'Give the reason (the workspace sees it).')
  const { data, error } = await client.rpc('plot_layout_lifecycle', { p_org: n.orgId, p_layout: a.layoutId, p_actor: a.staffProfileId, p_action: a.action, p_reason: reason, p_ticket: a.ticketId ?? null })
  if (error) return fail(409, /cannot|not an open removal/.test(error.message) ? error.message.replace(/^plot map: /, '').replace(/^./, (c) => c.toUpperCase()) + '.' : 'Could not change the map. Reload and try again.')
  await tell(client, n, EVENT[a.action], `plot_map_${a.action}:${a.layoutId}:${new Date().toISOString().slice(0, 16)}`, reason)
  return { ok: true, orgId: n.orgId, status: String(data) }
}

// ── Console lists ─────────────────────────────────────────────────────────────────────────────────────────────

/** Maps by status for the Published / Archived queue tabs: workspace, project, linked-unit count, age. */
export async function staffLayoutQueue(client: Db, statuses: ('published' | 'paused' | 'archived')[]) {
  const { data } = await client.from('plot_layouts').select('id, org_id, project_id, name, status, published_version_id, published_at, paused_at, archived_at, lifecycle_reason, updated_at')
    .in('status', statuses).order('updated_at', { ascending: false }).limit(200)
  const rows = (data ?? []) as { id: string; org_id: string; project_id: string; name: string; status: string; published_version_id: string | null; published_at: string | null; paused_at: string | null; archived_at: string | null; lifecycle_reason: string | null; updated_at: string }[]
  const ids = (k: 'org_id' | 'project_id') => [...new Set(rows.map((r) => r[k]))]
  const versions = rows.map((r) => r.published_version_id).filter(Boolean) as string[]
  const [{ data: orgs }, { data: projects }, { data: linked }] = await Promise.all([
    ids('org_id').length ? client.from('organisations').select('id, name').in('id', ids('org_id')) : Promise.resolve({ data: [] }),
    ids('project_id').length ? client.from('projects').select('id, name').in('id', ids('project_id')) : Promise.resolve({ data: [] }),
    versions.length ? client.from('plot_map_shapes').select('version_id').in('version_id', versions).not('unit_id', 'is', null).limit(20_000) : Promise.resolve({ data: [] }),
  ])
  const name = (list: unknown) => new Map(((list ?? []) as { id: string; name: string }[]).map((o) => [o.id, o.name]))
  const on = name(orgs), pn = name(projects)
  const count = new Map<string, number>()
  for (const s of (linked ?? []) as { version_id: string }[]) count.set(s.version_id, (count.get(s.version_id) ?? 0) + 1)
  return rows.map((r) => ({ ...r, orgName: on.get(r.org_id) ?? 'Workspace', projectName: pn.get(r.project_id) ?? 'Project', linkedUnits: r.published_version_id ? count.get(r.published_version_id) ?? 0 : 0 }))
}

// ── Measurements (20260145) ───────────────────────────────────────────────────────────────────────────────────

export interface StudioMeasurements {
  scale: MapScale | null
  roads: number
  plots: { label: string; dims: string | null; areaText: string | null; areaSqft: number | null; measuredSqft: number | null; facing: string | null; roadFt: number | null; off: boolean }[]
  /** Against the workspace's inventory sheet: counts only. Staff never see unit details; the workspace sees each row. */
  sheet: { ok: number; flagged: number; notInSheet: number; missingOnMap: number }
}

/** Each plot's printed and measured size, and how many plots disagree with the inventory sheet (counts only). */
export async function versionMeasurements(db: Db, orgId: string, versionId: string): Promise<StudioMeasurements | null> {
  const v = await version(db, orgId, versionId)
  if (!v || !v.image_width || !v.image_height) return null
  const page = { width: v.image_width, height: v.image_height }
  const [{ data: m }, { data: shapes }, { data: units }] = await Promise.all([
    db.from('plot_map_versions').select('measure').eq('id', v.id).maybeSingle(),
    db.from('plot_map_shapes').select('label, points, attrs, unit_id').eq('version_id', v.id).order('label').limit(2000),
    db.from('inventory_items').select('id, unit_number, area_value, area_unit, plot_area, plot_dimensions, facing, road_width_ft').eq('org_id', orgId).eq('project_id', v.project_id).limit(10_000),
  ])
  const measure = cleanMeasure((m as { measure?: unknown } | null)?.measure, page)
  const scale = measure.scale ?? null
  const list = ((shapes ?? []) as { label: string; points: Pt[]; attrs: unknown; unit_id: string | null }[]).map((s) => ({ label: s.label, points: s.points, attrs: cleanAttrs(s.attrs), unitId: s.unit_id }))
  const rec = reconcile(list, (units ?? []) as SheetUnit[], scale)
  return {
    scale, roads: measure.roads?.length ?? 0,
    plots: list.map((s) => {
      const measured = scale ? measuredSqft(s.points, scale) : null
      const a = s.attrs
      return { label: s.label, dims: a.dims ?? null, areaText: a.areaText ?? null, areaSqft: a.areaSqft ?? null, measuredSqft: measured, facing: a.facing ?? null, roadFt: a.roadFt ?? null,
        off: !!(measured && a.areaSqft && Math.abs(measured - a.areaSqft) / Math.max(measured, a.areaSqft) > 0.075) }
    }),
    sheet: { ok: rec.ok, flagged: rec.rows.filter((r) => r.issues.some((i) => i !== 'not_in_sheet')).length, notInSheet: rec.rows.filter((r) => r.issues.includes('not_in_sheet')).length, missingOnMap: rec.missingOnMap.length },
  }
}

/** Set the map's scale from one line of known length (staff), or clear it. Kept with the road widths already read. */
export async function setScale(db: Db, a: { orgId: string; versionId: string; edge: { a: Pt; b: Pt; length: number; unit: LengthUnit } | null }): Promise<{ ok: true; scale: MapScale | null } | Fail> {
  const v = await version(db, a.orgId, a.versionId)
  if (!v || !v.image_width || !v.image_height) return fail(404, 'Version not found.')
  if (!editable(v)) return fail(409, 'Only a draft version can be edited.')
  if (!(await mayDraw(db, v))) return fail(403, 'Staff may not draw on this version (no open request, fix ticket or workspace permission).')
  const page = { width: v.image_width, height: v.image_height }
  const scale = a.edge ? scaleFromEdge(a.edge.a, a.edge.b, a.edge.length, a.edge.unit, page) : null
  if (a.edge && !scale) return fail(422, 'Draw a longer line and give its real length.')
  const { data: m } = await db.from('plot_map_versions').select('measure').eq('id', v.id).maybeSingle()
  const cur = cleanMeasure((m as { measure?: unknown } | null)?.measure, page)
  const next = { ...(cur.roads ? { roads: cur.roads } : {}), ...(scale ? { scale } : {}) }
  const { error } = await db.from('plot_map_versions').update({ measure: next }).eq('id', v.id).eq('org_id', a.orgId).in('status', ['draft', 'rejected'])
  if (error) return /only on a draft/.test(error.message) ? fail(409, 'Only a draft version can be edited.') : fail(500, 'Could not save the scale.')
  return { ok: true, scale }
}
