// lib/plots/map-requests.ts — managed map set-up requests (migration 20260132, plot_map_setup_requests; server only).
// The workspace sends its layout file. Production X runs Rio's background engine (₹0, no AI) on it in Console → Map
// requests, refines the draft in the existing editor, and sends a preview. The workspace's owner or admin approves it
// ("Approve & Go Live": confirmed unit links applied, then submit → QA → approve → publish in one transaction) or asks
// for changes. Staff see only the request's file and its draft version (outlines and plot numbers; never units,
// prices or buyers), only while it is open; the file is deleted when the request closes.
import crypto from 'node:crypto'
import { announce } from '@/lib/notifications/announce'
import type { SupabaseClient } from '@supabase/supabase-js'
import { LIMITS, PLOT_MAP_BUCKET, checkSourceImage, cleanFileName, paths, sniffKind } from '@/lib/plots/files'
import { inspectPdf } from '@/lib/plots/pdf-inspect'
import { matchShapes } from '@/lib/plots/match'
import { DrawingError, type Drawing } from '@/lib/plots/trace/drawing'
import { looksLikeDxf, parseDxf, DXF_MAX_BYTES } from '@/lib/plots/trace/dxf'
import { readPdfVectors } from '@/lib/plots/trace/pdf-vector'
import { svgDrawing } from '@/lib/plots/trace/svg-geom'
import { traceDrawing, type TraceReport } from '@/lib/plots/trace/trace'
import { renderRaster, renderTrace, type RenderedPage } from '@/lib/plots/trace/render'
import type { Pt } from '@/lib/plots/geometry'
import { cleanAttrs, cleanMeasure, reconcile, type RecIssue, type SheetUnit, type ShapeAttrs, type VersionMeasure } from '@/lib/plots/measure'

type Db = SupabaseClient

export const MAP_REQUEST_BUCKET = 'plot-map-requests'
export const MAP_REQUEST_STATUSES = ['pending_review', 'processing', 'preview_sent', 'live', 'rejected', 'cancelled'] as const
export type MapRequestStatus = (typeof MAP_REQUEST_STATUSES)[number]
export const MAP_OPEN: readonly MapRequestStatus[] = ['pending_review', 'processing', 'preview_sent']
export const MAP_STATUS_LABEL: Record<MapRequestStatus, string> = {
  pending_review: 'Waiting for Production X', processing: 'Being set up', preview_sent: 'Preview ready for you',
  live: 'Live', rejected: 'Returned', cancelled: 'Cancelled',
}
export const MAP_STATUS_STAFF: Record<MapRequestStatus, string> = {
  pending_review: 'New', processing: 'In progress', preview_sent: 'Preview sent', live: 'Live', rejected: 'Returned', cancelled: 'Cancelled',
}
export type MapFileKind = 'dxf' | 'dwg' | 'pdf' | 'svg' | 'png' | 'jpeg'
/** DWG is kept for Production X (they convert it); the engine reads the others. */
export const MAP_FILE_ACCEPT = '.dwg,.dxf,.pdf,.svg,.png,.jpg,.jpeg'
export const MAP_FILE_LIMITS = { bytes: DXF_MAX_BYTES, imageBytes: LIMITS.imageBytes, svgBytes: 3_000_000, pdfPages: LIMITS.pdfPages } as const
/** Who sends and follows requests; only owners and admins approve a preview (it publishes the map). */
export const MAP_REQUEST_ROLES = ['owner', 'admin', 'manager'] as const
export const MAP_APPROVE_ROLES = ['owner', 'admin'] as const

export interface MapRequest {
  id: string; org_id: string; project_id: string; layout_id: string | null; file_kind: MapFileKind; file_name: string; file_bytes: number
  file_sha256: string; storage_path: string | null; note: string | null
  /** Which part of the project the file covers (20260137), as the sender typed it. */
  phase_name: string | null; tower_name: string | null; floor_info: string | null; status: MapRequestStatus; version_id: string | null
  engine_report: EngineReport | null; staff_message: string | null; client_message: string | null
  submitted_by: string | null; handled_by: string | null; decided_by: string | null
  created_at: string; updated_at: string; sent_at: string | null; closed_at: string | null
}
const COLUMNS = 'id, org_id, project_id, layout_id, file_kind, file_name, file_bytes, file_sha256, storage_path, note, phase_name, tower_name, floor_info, status, version_id, engine_report, staff_message, client_message, submitted_by, handled_by, decided_by, created_at, updated_at, sent_at, closed_at'

export interface EngineReport extends Partial<TraceReport> {
  source: MapFileKind
  mode: 'traced' | 'image' | 'vision'
  /** Vision Extract: outlines come from the drawn lines; the model only read numbers. `cropped`: who set the layout area. */
  vision?: { model: string; cells: number; tiles: number; tilesFailed: number; skippedByAi: number; unplaced: number; conflicts: string[]; cropped: 'staff' | 'auto' | 'none'; read?: number; placed?: number; swapped?: boolean; numbering?: string | null; style?: string; zones?: string[] }
  /** Vision Extract: cells set aside (green parks, roads/outside, boundary-sized or tiny shapes), unusable shapes, over the limit. */
  phase?: 'layout' | 'numbers'
  /** What the AI read printed with the plots (Rio universal P2). */
  measure?: { withDims: number; withArea: number; withFacing: number; roads: number; scale: { source: 'dimensions'; samples: number; spread: number } | null }
  layout?: { readBy?: 'grid' | 'blocks'; /** How the picture was prepared: light handling, gap closing (px), straightening. */ prep?: { binarize: 'global' | 'adaptive'; close: number; skewDeg: number; perspective: boolean }; textRemoved: number; rectified: number; snapped: number; overlapDropped: number; blocks: number; blockSizes: number[] }
  visionDropped?: { parks: number; roads: number; oversize: number; invalid: number; overLimit: number }
  /** PDF: the page the engine used, and how many closed outlines each page had. */
  page?: number
  pages?: { page: number; closed: number }[]
  ranAt: string
}

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

async function audit(db: Db, row: { org_id: string; actor_kind: 'member' | 'platform'; actor_profile_id?: string | null; actor_label?: string | null; action: string; target_id: string; metadata: Record<string, unknown> }) {
  await db.from('org_audit_logs').insert({ target_type: 'plot_map_setup_request', ...row }).then(() => undefined, () => undefined)
}
async function dropFile(db: Db, p: string | null) {
  if (p) await db.storage.from(MAP_REQUEST_BUCKET).remove([p]).then(() => undefined, () => undefined)
}
/** Tell the workspace's owners and admins about a map request: an in-app notification, and an e-mail (deduped, fail-safe). */
async function notify(db: Db, orgId: string, projectId: string, dedupe: string, title: string, body: string) {
  const { data: members } = await db.from('org_members').select('profile_id').eq('org_id', orgId).eq('status', 'active').in('role', ['owner', 'admin'])
  const rows = (members ?? []).map((m: { profile_id: string }) => ({
    org_id: orgId, recipient_profile_id: m.profile_id, type: 'plot_map', title: title.slice(0, 120), body: body.slice(0, 500),
    data: { project_id: projectId }, dedupe_key: dedupe,
  }))
  if (rows.length) await db.from('notifications').upsert(rows, { onConflict: 'recipient_profile_id,dedupe_key', ignoreDuplicates: true }).then(() => undefined, () => undefined)
  const { data: p } = await db.from('projects').select('name').eq('id', projectId).maybeSingle()
  const projectName = (p as { name?: string } | null)?.name ?? 'your project'
  await announce({
    orgId, to: 'admins', key: dedupe,
    email: { kind: 'plot_map_action_needed', args: (orgName, slug) => ({ orgName, projectName, what: `${title}. ${body}`.slice(0, 500), urlPath: `/${slug}/projects/${projectId}/map` }) },
  }, db as never)
}

// ── File checks (the bytes decide, not the name) ───────────────────────────────────────────────────────────────

export function classifyMapFile(bytes: Uint8Array, fileName: string): { ok: true; kind: MapFileKind } | { ok: false; error: string } {
  if (!bytes.length) return { ok: false, error: 'The file is empty.' }
  if (bytes.length > MAP_FILE_LIMITS.bytes) return { ok: false, error: 'The file is larger than 25 MB. Turn off hatching and unused layers, then export again.' }
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ''
  const sniffed = sniffKind(bytes)
  let kind: MapFileKind | null = sniffed
  if (!kind && looksLikeDxf(bytes)) kind = 'dxf'
  if (!kind && isDwg(bytes)) kind = 'dwg'
  if (!kind) {
    const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 2048)).replace(/^﻿/, '').trimStart()
    if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) kind = 'svg'
  }
  if (!kind) {
    if (ext === 'dwg') return { ok: false, error: 'This DWG file could not be read. In AutoCAD use Save As → DXF, or export the layout as a PDF.' }
    return { ok: false, error: 'Send the layout as DWG, DXF, PDF, SVG, PNG or JPG.' }
  }
  const expected: Record<MapFileKind, string[]> = { dxf: ['dxf'], dwg: ['dwg'], pdf: ['pdf'], svg: ['svg'], png: ['png'], jpeg: ['jpg', 'jpeg'] }
  if (ext && !expected[kind].includes(ext)) return { ok: false, error: `The file is really a ${kind.toUpperCase()}, not what its name says. Rename it or export it again.` }
  if ((kind === 'png' || kind === 'jpeg') && bytes.length > MAP_FILE_LIMITS.imageBytes) return { ok: false, error: `Pictures can be up to ${MAP_FILE_LIMITS.imageBytes / 1024 / 1024} MB.` }
  if (kind === 'svg' && bytes.length > MAP_FILE_LIMITS.svgBytes) return { ok: false, error: 'SVG layouts can be up to 3 MB. Simplify the drawing and export again.' }
  return { ok: true, kind }
}

/** AutoCAD DWG: the file starts with its release code, "AC10" and two digits (AC1015 … AC1032). */
export function isDwg(bytes: Uint8Array): boolean {
  if (bytes.length < 128) return false
  const head = String.fromCharCode(...bytes.subarray(0, 6))
  return /^AC10\d\d$/.test(head)
}

async function checkContent(bytes: Uint8Array, kind: MapFileKind): Promise<string | null> {
  if (kind === 'pdf') { const r = await inspectPdf(bytes); return r.ok ? null : r.error }
  if (kind === 'png' || kind === 'jpeg') { const r = checkSourceImage(bytes, kind); return 'error' in r ? r.error : null }
  if (kind === 'svg' && /<!ENTITY/i.test(new TextDecoder().decode(bytes))) return 'The file declares XML entities, which are not allowed. Export it again as a plain SVG.'
  return null
}

// ── Workspace side ─────────────────────────────────────────────────────────────────────────────────────────────

const TMP = (orgId: string) => `tmp/${orgId}`
const HOUR_MS = 60 * 60 * 1000

/** A one-time signed URL for the browser to put the file (up to 25 MB) in the private bucket's hand-over folder. */
export async function startMapRequestUpload(db: Db, orgId: string): Promise<{ path: string; token: string } | null> {
  const bucket = db.storage.from(MAP_REQUEST_BUCKET)
  const { data: old } = await bucket.list(TMP(orgId), { limit: 100 })
  const stale = (old ?? []).filter((o) => o.created_at && Date.now() - new Date(o.created_at).getTime() > HOUR_MS).map((o) => `${TMP(orgId)}/${o.name}`)
  if (stale.length) await bucket.remove(stale)
  const p = `${TMP(orgId)}/${crypto.randomUUID()}`
  const { data, error } = await bucket.createSignedUploadUrl(p)
  return error || !data ? null : { path: p, token: data.token }
}

/** Sends the uploaded layout to Production X. Checked (type, size, structure), stored privately, not traced yet. */
export interface MapRequestScope { phaseName?: string | null; towerName?: string | null; floorInfo?: string | null }
const scopeText = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) || null

export async function submitMapRequest(db: Db, args: { orgId: string; projectId: string; profileId: string; path: string; fileName: string; note: string | null; scope?: MapRequestScope }):
  Promise<{ ok: true; id: string } | Fail> {
  if (!new RegExp(`^${TMP(args.orgId)}/[0-9a-f-]{36}$`).test(args.path)) return fail(400, 'The upload was not received. Please choose the file again.')
  const bucket = db.storage.from(MAP_REQUEST_BUCKET)
  const { data: blob } = await bucket.download(args.path)
  await bucket.remove([args.path])
  if (!blob) return fail(400, 'The upload was not received. Please choose the file again.')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const c = classifyMapFile(bytes, args.fileName)
  if (!c.ok) return fail(415, c.error)
  const problem = await checkContent(bytes, c.kind)
  if (problem) return fail(422, problem)
  const { data: open } = await db.from('plot_map_setup_requests').select('id').eq('project_id', args.projectId).in('status', [...MAP_OPEN]).limit(1).maybeSingle()
  if (open) return fail(409, 'This project already has a map request in progress. Wait for it, or cancel it first.')
  const id = crypto.randomUUID()
  const stored = `${args.orgId}/${id}`
  const mime: Record<MapFileKind, string> = { dxf: 'application/dxf', dwg: 'application/octet-stream', pdf: 'application/pdf', svg: 'image/svg+xml', png: 'image/png', jpeg: 'image/jpeg' }
  const { error: upErr } = await bucket.upload(stored, bytes, { contentType: mime[c.kind], upsert: false })
  if (upErr) return fail(500, 'The file could not be saved. Please try again.')
  const { error } = await db.from('plot_map_setup_requests').insert({
    id, org_id: args.orgId, project_id: args.projectId, file_kind: c.kind, file_name: cleanFileName(args.fileName), file_bytes: bytes.length,
    file_sha256: crypto.createHash('sha256').update(bytes).digest('hex'), storage_path: stored, note: args.note?.trim().slice(0, 1000) || null,
    phase_name: scopeText(args.scope?.phaseName), tower_name: scopeText(args.scope?.towerName), floor_info: scopeText(args.scope?.floorInfo),
    submitted_by: args.profileId,
  })
  if (error) {
    await dropFile(db, stored)
    if (/uq_plot_map_setup_requests_open|duplicate key/i.test(error.message)) return fail(409, 'This project already has a map request in progress.')
    if (/not active/.test(error.message)) return fail(403, 'The Interactive Plot Map add-on is not active for this project.')
    return fail(500, 'The request could not be sent. Please try again.')
  }
  await audit(db, { org_id: args.orgId, actor_kind: 'member', actor_profile_id: args.profileId, action: 'plot_map.request_sent', target_id: id, metadata: { project_id: args.projectId, file_kind: c.kind } })
  return { ok: true, id }
}

export async function getMapRequest(db: Db, id: string, orgId?: string): Promise<MapRequest | null> {
  let q = db.from('plot_map_setup_requests').select(COLUMNS).eq('id', id)
  if (orgId) q = q.eq('org_id', orgId)
  const { data } = await q.maybeSingle()
  return (data as MapRequest | null) ?? null
}

/** The project's latest requests (no file paths). */
export async function projectMapRequests(db: Db, orgId: string, projectId: string, limit = 5) {
  const { data } = await db.from('plot_map_setup_requests').select('id, file_kind, file_name, status, note, staff_message, client_message, version_id, engine_report, created_at, sent_at, closed_at')
    .eq('org_id', orgId).eq('project_id', projectId).order('created_at', { ascending: false }).limit(limit)
  return (data ?? []) as Pick<MapRequest, 'id' | 'file_kind' | 'file_name' | 'status' | 'note' | 'staff_message' | 'client_message' | 'version_id' | 'engine_report' | 'created_at' | 'sent_at' | 'closed_at'>[]
}

export interface MapPreview {
  requestId: string
  imageUrl: string | null
  width: number; height: number
  shapes: { id: string; label: string; points: Pt[]; linked: boolean }[]
  /** Suggested links: plot number = unit number (the approver confirms each). */
  suggestions: { shapeId: string; label: string; unitId: string; unitNumber: string }[]
  unmatchedPlots: string[]
  unitsWithoutPlot: string[]
  flagged: string[]
  /** Plot sizes against the workspace's own inventory (20260145): every plot that disagrees, plus counts. Square feet. */
  sizes: SizeCheck
}
export interface SizeCheck {
  checked: number; ok: number; scaled: boolean
  rows: { label: string; unitNumber: string | null; mapSqft: number | null; measuredSqft: number | null; sheetSqft: number | null; mapFacing: string | null; sheetFacing: string | null; issues: RecIssue[] }[]
}

/** What the workspace sees for a preview waiting for it: the page, the outlines and the suggested links. */
export async function mapPreview(db: Db, orgId: string, r: MapRequest): Promise<MapPreview | null> {
  if (r.status !== 'preview_sent' || !r.version_id) return null
  const { data: v } = await db.from('plot_map_versions').select('id, image_path, image_width, image_height, render_status, backdrop_path, measure').eq('org_id', orgId).eq('id', r.version_id).maybeSingle()
  if (!v || v.render_status !== 'ready') return null
  const [{ data: shapes }, { data: units }, signed] = await Promise.all([
    db.from('plot_map_shapes').select('id, label, points, unit_id, attrs').eq('org_id', orgId).eq('version_id', v.id).order('label').limit(2000),
    db.from('inventory_items').select('id, unit_number, area_value, area_unit, plot_area, plot_dimensions, facing, road_width_ft').eq('org_id', orgId).eq('project_id', r.project_id).limit(10_000),
    db.storage.from(PLOT_MAP_BUCKET).createSignedUrl(v.backdrop_path ?? v.image_path, 600),
  ])
  const list = (shapes ?? []) as { id: string; label: string; points: Pt[]; unit_id: string | null; attrs?: unknown }[]
  const sizes = sizeCheck(list, (units ?? []) as SheetUnit[], v.measure, { width: v.image_width!, height: v.image_height! })
  const linkedUnits = new Set(list.map((s) => s.unit_id).filter(Boolean))
  const open = list.filter((s) => !s.unit_id)
  const free = ((units ?? []) as { id: string; unit_number: string }[]).filter((u) => !linkedUnits.has(u.id))
  const m = matchShapes(open.map((s) => s.label), free)
  const byLabel = new Map(open.map((s) => [s.label, s.id]))
  const report = r.engine_report
  return {
    requestId: r.id, imageUrl: signed.data?.signedUrl ?? null, width: v.image_width!, height: v.image_height!,
    shapes: list.map((s) => ({ id: s.id, label: s.label, points: s.points, linked: !!s.unit_id })),
    suggestions: m.links.map((l) => ({ shapeId: byLabel.get(l.shapeKey)!, label: l.shapeKey, unitId: l.unitId, unitNumber: l.unitNumber })),
    unmatchedPlots: m.unmatchedShapes, unitsWithoutPlot: m.unitsWithoutShape,
    flagged: [...(report?.unnumbered ?? []), ...(report?.duplicates ?? [])].filter((l) => list.some((s) => s.label.startsWith(l))),
    sizes,
  }
}

/** Each plot's printed (and, with a scale, measured) size, facing and road against the unit of the same number in the
 *  workspace's own sheet. Workspace-side only: staff see counts (lib/plots/studio-server.ts). */
export function sizeCheck(list: { label: string; points: Pt[]; unit_id: string | null; attrs?: unknown }[], units: SheetUnit[], measure: unknown, page: { width: number; height: number }): SizeCheck {
  const scale = cleanMeasure(measure, page).scale ?? null
  const rec = reconcile(list.map((s) => ({ label: s.label, points: s.points, attrs: cleanAttrs(s.attrs), unitId: s.unit_id })), units, scale)
  const num = new Map(units.map((u) => [u.id, String(u.unit_number)]))
  return {
    checked: rec.rows.length, ok: rec.ok, scaled: !!scale,
    rows: rec.rows.filter((x) => x.issues.length).slice(0, 300).map((x) => ({ label: x.label, unitNumber: x.unitId ? num.get(x.unitId) ?? null : null, mapSqft: x.mapSqft, measuredSqft: x.measuredSqft, sheetSqft: x.sheetSqft, mapFacing: x.mapFacing, sheetFacing: x.sheetFacing, issues: x.issues })),
  }
}

/** The workspace cancels an open request, or asks for changes to a preview. */
export async function memberMapRequestAction(db: Db, args: { orgId: string; profileId: string; id: string; action: 'cancel' | 'changes'; note: string | null }):
  Promise<{ ok: true } | Fail> {
  const r = await getMapRequest(db, args.id, args.orgId)
  if (!r) return fail(404, 'Request not found.')
  if (args.action === 'cancel') {
    if (!MAP_OPEN.includes(r.status)) return fail(409, 'This request is already closed.')
    const { error } = await db.from('plot_map_setup_requests').update({ status: 'cancelled', closed_at: new Date().toISOString(), storage_path: null }).eq('id', r.id).eq('status', r.status)
    if (error) return fail(409, 'The request changed meanwhile — reload the page.')
    await dropFile(db, r.storage_path)
  } else {
    if (r.status !== 'preview_sent') return fail(409, 'Only a preview waiting for you can be sent back.')
    if (!args.note?.trim()) return fail(400, 'Say what should change.')
    const { error } = await db.from('plot_map_setup_requests').update({ status: 'pending_review', client_message: args.note.trim().slice(0, 1000), sent_at: null })
      .eq('id', r.id).eq('status', 'preview_sent')
    if (error) return fail(409, 'The request changed meanwhile — reload the page.')
  }
  await audit(db, { org_id: args.orgId, actor_kind: 'member', actor_profile_id: args.profileId, action: args.action === 'cancel' ? 'plot_map.request_cancelled' : 'plot_map.request_changes', target_id: r.id, metadata: {} })
  return { ok: true }
}

/** "Approve & Go Live": the approver's confirmed links, then the existing review steps, in one transaction. */
export async function goLive(db: Db, args: { orgId: string; profileId: string; id: string; links: { shapeId: string; unitId: string }[] }):
  Promise<{ ok: true; versionId: string; linked: number } | Fail> {
  const r = await getMapRequest(db, args.id, args.orgId)
  if (!r) return fail(404, 'Request not found.')
  if (r.status !== 'preview_sent') return fail(409, 'Only a preview waiting for you can go live.')
  const { data, error } = await db.rpc('plot_map_request_go_live', {
    p_org: args.orgId, p_request: r.id, p_actor: args.profileId, p_links: args.links.map((l) => ({ shape_id: l.shapeId, unit_id: l.unitId })),
  })
  if (error) {
    if (error.code === '42501') return fail(403, 'Only owners and admins approve a map.')
    if (/uq_plot_map_shapes_unit|duplicate key/i.test(error.message)) return fail(409, 'A unit is linked to two plots. Untick one and try again.')
    if (/unit belongs to another/i.test(error.message)) return fail(400, 'A suggested unit is not in this project.')
    if (/not active/.test(error.message)) return fail(403, 'The Interactive Plot Map add-on is not active for this project.')
    if (/draw at least one plot|not ready/.test(error.message)) return fail(409, 'The preview has no plots yet. Ask Production X to finish it.')
    return fail(409, 'The preview changed meanwhile — reload the page.')
  }
  const res = data as { version_id: string; linked: number }
  await db.from('plot_map_setup_requests').update({ storage_path: null }).eq('id', r.id)
  await dropFile(db, r.storage_path)
  return { ok: true, versionId: res.version_id, linked: Number(res.linked ?? 0) }
}

// ── Production X (console) ──────────────────────────────────────────────────────────────────────────────────────

export async function countNewMapRequests(db: unknown): Promise<number> {
  // New set-up requests, plus open tickets about live maps (20260137) — both wait for Production X.
  const [{ count }, { count: tickets }] = await Promise.all([
    (db as Db).from('plot_map_setup_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending_review'),
    (db as Db).from('plot_map_support_tickets').select('id', { count: 'exact', head: true }).eq('status', 'open'),
  ])
  return (count ?? 0) + (tickets ?? 0)
}

export async function staffMapQueue(db: Db, statuses: readonly MapRequestStatus[]) {
  const { data } = await db.from('plot_map_setup_requests').select('id, org_id, project_id, file_kind, file_name, file_bytes, status, note, phase_name, tower_name, floor_info, client_message, version_id, engine_report, created_at, updated_at, sent_at, closed_at')
    .in('status', [...statuses]).order('created_at', { ascending: true }).limit(200)
  const rows = (data ?? []) as (Pick<MapRequest, 'id' | 'org_id' | 'project_id' | 'file_kind' | 'file_name' | 'file_bytes' | 'status' | 'note' | 'phase_name' | 'tower_name' | 'floor_info' | 'client_message' | 'version_id' | 'engine_report' | 'created_at' | 'updated_at' | 'sent_at' | 'closed_at'>)[]
  const orgIds = [...new Set(rows.map((r) => r.org_id))], projectIds = [...new Set(rows.map((r) => r.project_id))]
  const [{ data: orgs }, { data: projects }] = await Promise.all([
    orgIds.length ? db.from('organisations').select('id, name').in('id', orgIds) : Promise.resolve({ data: [] }),
    projectIds.length ? db.from('projects').select('id, name').in('id', projectIds) : Promise.resolve({ data: [] }),
  ])
  const on = new Map(((orgs ?? []) as { id: string; name: string }[]).map((o) => [o.id, o.name]))
  const pn = new Map(((projects ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]))
  return rows.map((r) => ({ ...r, orgName: on.get(r.org_id) ?? 'Workspace', projectName: pn.get(r.project_id) ?? 'Project' }))
}

/** A 10-minute link to the sent file, for staff, while the request is open. */
export async function mapRequestFileUrl(db: Db, r: MapRequest): Promise<string | null> {
  if (!r.storage_path || !MAP_OPEN.includes(r.status)) return null
  const { data } = await db.storage.from(MAP_REQUEST_BUCKET).createSignedUrl(r.storage_path, 600, { download: r.file_name })
  return data?.signedUrl ?? null
}

/** The workspace's own copy of its sent file (a 10-minute download link), while the request is open. */
export async function memberMapRequestFileUrl(db: Db, orgId: string, id: string): Promise<string | null> {
  const r = await getMapRequest(db, id, orgId)
  return r ? mapRequestFileUrl(db, r) : null
}

/** The map (layout) the request's version goes on: the request's own, the project's newest, or a new one. */
async function layoutFor(db: Db, r: MapRequest): Promise<string | null> {
  if (r.layout_id) return r.layout_id
  const { data: existing } = await db.from('plot_layouts').select('id').eq('org_id', r.org_id).eq('project_id', r.project_id).order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (existing) return existing.id
  for (const name of ['Master plan', 'Master plan (Production X)', `Master plan ${new Date().toISOString().slice(0, 10)}`]) {
    const { data, error } = await db.from('plot_layouts').insert({ org_id: r.org_id, project_id: r.project_id, name }).select('id').single()
    if (data) return data.id
    if (error?.code !== '23505') return null
  }
  return null
}

/** Rio's background engine: reads the file, traces plots (vector files) or prepares the picture (images), and
 *  saves a new DRAFT version of the project's map with the outlines. Nothing is linked, approved or published. */
export async function runMapEngine(db: Db, args: { id: string; staffUserId: string; page?: number | null }):
  Promise<{ ok: true; versionId: string; report: EngineReport } | Fail> {
  const r = await getMapRequest(db, args.id)
  if (!r) return fail(404, 'Request not found.')
  if (r.status !== 'pending_review' && r.status !== 'processing') return fail(409, 'Only a new request, or one in progress, can be run.')
  if (!r.storage_path) return fail(410, 'The file is no longer stored.')
  if (r.file_kind === 'dwg') return fail(422, 'DWG files are not traced. Download it, then return the request asking for a DXF or PDF export, or prepare the map by hand.')
  const { data: blob } = await db.storage.from(MAP_REQUEST_BUCKET).download(r.storage_path)
  if (!blob) return fail(500, 'The file could not be opened.')
  const bytes = new Uint8Array(await blob.arrayBuffer())

  let rendered: RenderedPage
  let shapes: { label: string; points: Pt[] }[] = []
  const report: EngineReport = { source: r.file_kind, mode: 'traced', ranAt: new Date().toISOString() }
  try {
    if (r.file_kind === 'png' || r.file_kind === 'jpeg') {
      rendered = await renderRaster(bytes)
      report.mode = 'image'
    } else {
      let drawing: Drawing
      if (r.file_kind === 'dxf') drawing = parseDxf(bytes)
      else if (r.file_kind === 'svg') drawing = svgDrawing(new TextDecoder().decode(bytes))
      else {
        const pages = await readPdfVectors(bytes)
        report.pages = pages.map((p) => ({ page: p.page, closed: p.closed }))
        const chosen = args.page ? pages.find((p) => p.page === args.page) : [...pages].sort((a, b) => b.closed - a.closed || a.page - b.page)[0]
        if (!chosen) return fail(400, 'That page is not in the PDF.')
        if (chosen.closed < 3) return fail(422, 'This PDF has no vector outlines on that page (it looks scanned or flattened). Use Rio Vision Extract (AI), ask the client for the DXF, or draw the plots by hand.')
        report.page = chosen.page
        drawing = chosen.drawing
      }
      const t = traceDrawing(drawing)
      // Kept small: counts, and at most 100 flagged plot numbers of each kind.
      Object.assign(report, t.report, {
        unnumbered: t.report.unnumbered.slice(0, 100), duplicates: t.report.duplicates.slice(0, 100), unusedNumbers: t.report.unusedNumbers.slice(0, 100),
      })
      shapes = t.shapes.map((s) => ({ label: s.label, points: s.points }))
      rendered = await renderTrace(drawing, t)
    }
  } catch (e) {
    if (e instanceof DrawingError) return fail(422, e.message)
    return fail(422, 'The file could not be read. Ask the client to export it again.')
  }

  return persistDraft(db, { r, staffUserId: args.staffUserId, rendered, shapes, report })
}

/** Saves the engine's (or Vision Extract's) result as a new DRAFT version of the project's map: the page image, its
 *  document, the outlines, and the request moved to "processing". Nothing is linked, approved or published. */
export async function persistDraft(db: Db, args: { r: MapRequest; staffUserId: string; rendered: RenderedPage; shapes: { label: string; points: Pt[]; attrs?: ShapeAttrs }[]; report: EngineReport; /** Scale and road widths read from the page (migration 20260145). */ measure?: VersionMeasure }):
  Promise<{ ok: true; versionId: string; report: EngineReport } | Fail> {
  const { r, rendered, shapes, report } = args
  const layoutId = await layoutFor(db, r)
  if (!layoutId) return fail(500, 'Could not prepare the project’s map.')
  const docId = crypto.randomUUID(), versionId = crypto.randomUUID()
  const docPath = paths.original(r.org_id, r.project_id, docId, 'png')
  const pagePath = paths.page(r.org_id, r.project_id, versionId), thumbPath = paths.thumb(r.org_id, r.project_id, versionId)
  const store = db.storage.from(PLOT_MAP_BUCKET)
  const put = (p: string, b: Uint8Array) => store.upload(p, b, { contentType: 'image/png', upsert: false })
  const ups = await Promise.all([put(docPath, rendered.page), put(pagePath, rendered.page), put(thumbPath, rendered.thumb)])
  const cleanup = () => store.remove([docPath, pagePath, thumbPath]).then(() => undefined, () => undefined)
  if (ups.some((u) => u.error)) { await cleanup(); return fail(500, 'The map image could not be stored. Try again.') }

  const base = r.file_name.replace(/\.[a-z0-9]+$/i, '').slice(0, 180) || 'layout'
  const { error: dErr } = await db.from('plot_map_documents').insert({
    id: docId, org_id: r.org_id, project_id: r.project_id, layout_id: layoutId, kind: 'png', file_name: `${base} (Production X).png`.slice(0, 200),
    byte_size: rendered.page.length, storage_path: docPath, sha256: crypto.createHash('sha256').update(rendered.page).digest('hex'), status: 'ready',
    page_count: 1, pages: [{ page: 1, width: rendered.width, height: rendered.height, rotate: 0 }], checked_at: new Date().toISOString(),
  })
  if (dErr) { await cleanup(); return fail(/not active/.test(dErr.message) ? 403 : 500, /not active/.test(dErr.message) ? 'The Interactive Plot Map add-on is not active for this project.' : 'Could not save the map.') }
  const { data: no } = await db.rpc('next_plot_map_version_no', { p_layout: layoutId })
  const { error: vErr } = await db.from('plot_map_versions').insert({
    id: versionId, org_id: r.org_id, project_id: r.project_id, layout_id: layoutId, document_id: docId, version_no: Number(no ?? 1), page: 1, rotation: 0,
    status: 'draft', render_status: 'ready', image_path: pagePath, thumb_path: thumbPath, image_width: rendered.width, image_height: rendered.height,
    ...(args.measure ? { measure: args.measure } : {}),
    render: { renderer: report.mode === 'traced' ? 'rio-trace' : report.mode === 'vision' ? 'rio-vision' : 'rio-image', rendererVersion: '1', source: r.file_kind, sourcePage: report.page ?? 1, longEdge: Math.max(rendered.width, rendered.height) },
  })
  if (vErr) { await cleanup(); return fail(500, 'Could not save the map version.') }
  for (let i = 0; i < shapes.length; i += 500) {
    const { error } = await db.from('plot_map_shapes').insert(shapes.slice(i, i + 500).map((s) => ({
      org_id: r.org_id, project_id: r.project_id, version_id: versionId, label: s.label, kind: 'polygon', points: s.points, source: 'auto_trace', attrs: cleanAttrs(s.attrs),
    })))
    if (error) return fail(500, 'The outlines could not be saved. Run the engine again.')
  }
  const { error } = await db.from('plot_map_setup_requests').update({
    status: 'processing', version_id: versionId, layout_id: layoutId, engine_report: report, handled_by: args.staffUserId,
  }).eq('id', r.id).in('status', ['pending_review', 'processing'])
  if (error) return fail(409, 'The request changed meanwhile — reload the page.')
  return { ok: true, versionId, report }
}

/** Staff decisions: start (no engine run, e.g. after the client asked for changes), send the preview, take it back,
 *  or return the request with a reason. */
export async function staffMapRequestAction(db: Db, args: { id: string; staffUserId: string; staffLabel: string; action: 'resume' | 'send' | 'recall' | 'reject'; message: string | null }):
  Promise<{ ok: true; orgId: string } | Fail> {
  const r = await getMapRequest(db, args.id)
  if (!r) return fail(404, 'Request not found.')
  const message = args.message?.trim().slice(0, 1000) || null
  const now = new Date().toISOString()
  const upd = (values: Record<string, unknown>, from: MapRequestStatus) =>
    db.from('plot_map_setup_requests').update({ ...values, handled_by: args.staffUserId }).eq('id', r.id).eq('status', from)
  if (args.action === 'resume') {
    if (r.status !== 'pending_review' || !r.version_id) return fail(409, 'Run the engine first; there is no draft to continue.')
    const { data: v } = await db.from('plot_map_versions').select('status').eq('id', r.version_id).maybeSingle()
    if (!v || (v.status !== 'draft' && v.status !== 'rejected')) return fail(409, 'The draft is no longer editable. Run the engine again.')
    const { error } = await upd({ status: 'processing' }, 'pending_review')
    if (error) return fail(409, 'The request changed meanwhile — reload the page.')
  } else if (args.action === 'send') {
    if (r.status !== 'processing' || !r.version_id) return fail(409, 'Run the engine first; only a prepared draft can be sent.')
    const { count } = await db.from('plot_map_shapes').select('id', { count: 'exact', head: true }).eq('version_id', r.version_id)
    if (!count) return fail(422, 'The draft has no plots. Draw them in the editor first.')
    const { error } = await upd({ status: 'preview_sent', staff_message: message, sent_at: now }, 'processing')
    if (error) return fail(409, /preview must be a ready draft/.test(error.message) ? 'The draft is no longer editable. Run the engine again.' : 'The request changed meanwhile — reload the page.')
    await notify(db, r.org_id, r.project_id, `plot_map:request_preview:${r.id}:${now.slice(0, 16)}`, 'Your plot map preview is ready', 'Open the project’s plot map to check it, then approve it to go live or ask for changes.')
  } else if (args.action === 'recall') {
    if (r.status !== 'preview_sent') return fail(409, 'Only a sent preview can be taken back.')
    const { error } = await upd({ status: 'processing', sent_at: null }, 'preview_sent')
    if (error) return fail(409, 'The request changed meanwhile — reload the page.')
  } else {
    if (!MAP_OPEN.includes(r.status)) return fail(409, 'This request is already closed.')
    if (!message) return fail(400, 'Tell the workspace why (it is shown to them).')
    const { error } = await upd({ status: 'rejected', staff_message: message, closed_at: now, storage_path: null }, r.status)
    if (error) return fail(409, 'The request changed meanwhile — reload the page.')
    await dropFile(db, r.storage_path)
    await notify(db, r.org_id, r.project_id, `plot_map:request_returned:${r.id}`, 'Production X returned your map request', message)
  }
  await audit(db, { org_id: r.org_id, actor_kind: 'platform', actor_label: `Production X · ${args.staffLabel}`.slice(0, 120), action: `plot_map.request_${args.action === 'reject' ? 'returned' : args.action === 'send' ? 'preview_sent' : args.action === 'recall' ? 'preview_recalled' : 'resumed'}`, target_id: r.id, metadata: {} })
  return { ok: true, orgId: r.org_id }
}

/** Platform audit trail entry in the workspace's log for an engine run (the route also writes the platform log). */
export async function auditEngineRun(db: Db, r: { id: string; orgId: string; staffLabel: string; versionId: string; plots: number }) {
  await audit(db, { org_id: r.orgId, actor_kind: 'platform', actor_label: `Production X · ${r.staffLabel}`.slice(0, 120), action: 'plot_map.request_engine_run', target_id: r.id, metadata: { version_id: r.versionId, plots: r.plots } })
}
