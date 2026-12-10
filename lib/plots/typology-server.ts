// lib/plots/typology-server.ts — Virtual Sales Gallery B2, server side (service client; every caller has passed
// gatePlotMapWrite for this workspace + project). Typology packs → floor tabs → plan images (WebP desktop + mobile
// in the private gallery-assets bucket) → Room Specifications; units point at a pack through visual_type_id.
import crypto from 'node:crypto'
import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import { GALLERY_BUCKET, GALLERY_LIMITS, GALLERY_TMP_PATH, galleryTmpDir, ownsGalleryPath } from '@/lib/plots/gallery'
import { TURNTABLE_MAX_PX, TYPOLOGY_LIMITS, frameName, naturalCompare, normaliseRooms, planPaths, planSizes, turntablePrefix, validFloorLabel, validFrameCount, type RoomInput } from '@/lib/plots/typology'

type Db = SupabaseClient
type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })
const swallow = () => undefined

export interface PackFloor { id: string; label: string; sortOrder: number; plan: { path: string; mobilePath: string; width: number; height: number } | null; rooms: { id: string; name: string; dimensions: string | null; areaSqft: number | null; note: string | null; pin: { x: number; y: number } | null }[] }
export interface Pack { id: string; name: string; viewMode: 'plan' | 'turntable'; frameCount: number | null; framesPrefix: string | null; floors: PackFloor[]; unitCount: number }

/** A pack of this project and workspace, or null (never trust ids from the browser). */
async function ownPack(db: Db, orgId: string, projectId: string, visualId: string) {
  const { data } = await db.from('unit_type_visuals').select('id, name').eq('org_id', orgId).eq('project_id', projectId).eq('id', visualId).maybeSingle()
  return data as { id: string; name: string } | null
}
async function ownFloor(db: Db, orgId: string, projectId: string, visualId: string, floorId: string) {
  if (!(await ownPack(db, orgId, projectId, visualId))) return null
  const { data } = await db.from('unit_type_floors').select('id, plan_path, plan_mobile_path').eq('org_id', orgId).eq('visual_id', visualId).eq('id', floorId).maybeSingle()
  return data as { id: string; plan_path: string | null; plan_mobile_path: string | null } | null
}

export async function listPacks(db: Db, orgId: string, projectId: string): Promise<Pack[]> {
  const { data: packs } = await db.from('unit_type_visuals').select('id, name, view_mode, frame_count, frames_prefix, sort_order').eq('org_id', orgId).eq('project_id', projectId).order('sort_order').order('name')
  if (!packs?.length) return []
  const ids = packs.map((p) => p.id as string)
  const { data: floors } = await db.from('unit_type_floors').select('id, visual_id, label, sort_order, plan_path, plan_mobile_path, plan_width, plan_height').eq('org_id', orgId).in('visual_id', ids).order('sort_order')
  const floorIds = (floors ?? []).map((f) => f.id as string)
  const { data: rooms } = floorIds.length ? await db.from('unit_type_rooms').select('id, floor_id, name, dimensions, area_sqft, note, pin_x, pin_y, sort_order').eq('org_id', orgId).in('floor_id', floorIds).order('sort_order') : { data: [] }
  const { data: units } = await db.from('inventory_items').select('visual_type_id').eq('org_id', orgId).eq('project_id', projectId).in('visual_type_id', ids)
  const counts = new Map<string, number>()
  for (const u of units ?? []) counts.set(u.visual_type_id as string, (counts.get(u.visual_type_id as string) ?? 0) + 1)
  return packs.map((p) => ({
    id: p.id as string, name: p.name as string, viewMode: p.view_mode as 'plan' | 'turntable', frameCount: (p.frame_count as number | null) ?? null, framesPrefix: (p.frames_prefix as string | null) ?? null, unitCount: counts.get(p.id as string) ?? 0,
    floors: (floors ?? []).filter((f) => f.visual_id === p.id).map((f) => ({
      id: f.id as string, label: f.label as string, sortOrder: f.sort_order as number,
      plan: f.plan_path && f.plan_mobile_path && f.plan_width && f.plan_height ? { path: f.plan_path as string, mobilePath: f.plan_mobile_path as string, width: f.plan_width as number, height: f.plan_height as number } : null,
      rooms: (rooms ?? []).filter((r) => r.floor_id === f.id).map((r) => ({
        id: r.id as string, name: r.name as string, dimensions: (r.dimensions as string | null) ?? null, areaSqft: r.area_sqft === null ? null : Number(r.area_sqft), note: (r.note as string | null) ?? null,
        pin: r.pin_x === null || r.pin_y === null ? null : { x: Number(r.pin_x), y: Number(r.pin_y) },
      })),
    })),
  }))
}

export async function createPack(db: Db, a: { orgId: string; projectId: string; profileId: string; name: string }): Promise<{ ok: true; id: string } | Fail> {
  const name = a.name.replace(/\s+/g, ' ').trim().slice(0, 80)
  if (!name) return fail(400, 'Give the unit type a name, e.g. “3 BHK · Type A”.')
  const { count } = await db.from('unit_type_visuals').select('id', { count: 'exact', head: true }).eq('org_id', a.orgId).eq('project_id', a.projectId)
  if ((count ?? 0) >= TYPOLOGY_LIMITS.packsPerProject) return fail(409, `A project can have up to ${TYPOLOGY_LIMITS.packsPerProject} unit types.`)
  const { data, error } = await db.from('unit_type_visuals').insert({ org_id: a.orgId, project_id: a.projectId, name, updated_by: a.profileId, sort_order: count ?? 0 }).select('id').single()
  if (error || !data) return fail(409, 'A unit type with this name already exists in the project.')
  await audit(db, a.orgId, a.profileId, 'gallery.pack_created', data.id as string, { name })
  return { ok: true, id: data.id as string }
}

export async function deletePack(db: Db, a: { orgId: string; projectId: string; profileId: string; visualId: string }): Promise<{ ok: true } | Fail> {
  const pack = await ownPack(db, a.orgId, a.projectId, a.visualId)
  if (!pack) return fail(404, 'Unit type not found.')
  const { data: floors } = await db.from('unit_type_floors').select('plan_path, plan_mobile_path').eq('org_id', a.orgId).eq('visual_id', a.visualId)
  const { data: turn } = await db.from('unit_type_visuals').select('frame_count, frames_prefix').eq('org_id', a.orgId).eq('id', a.visualId).maybeSingle()
  const { error } = await db.from('unit_type_visuals').delete().eq('org_id', a.orgId).eq('id', a.visualId) // floors + rooms cascade; units fall back to no pack
  if (error) return fail(409, 'The unit type could not be deleted.')
  const files = (floors ?? []).flatMap((f) => [f.plan_path, f.plan_mobile_path] as (string | null)[]).filter((p): p is string => ownsGalleryPath(a.orgId, a.projectId, p))
  files.push(...frameFiles(a.orgId, a.projectId, turn?.frames_prefix as string | null, turn?.frame_count as number | null))
  if (files.length) await db.storage.from(GALLERY_BUCKET).remove(files).then(swallow, swallow)
  await audit(db, a.orgId, a.profileId, 'gallery.pack_deleted', a.visualId, { name: pack.name })
  return { ok: true }
}

export async function addFloor(db: Db, a: { orgId: string; projectId: string; profileId: string; visualId: string; label: string }): Promise<{ ok: true; id: string } | Fail> {
  if (!(await ownPack(db, a.orgId, a.projectId, a.visualId))) return fail(404, 'Unit type not found.')
  const label = validFloorLabel(a.label)
  if (!label) return fail(400, 'Name the floor, e.g. Ground, First or Terrace.')
  const { count } = await db.from('unit_type_floors').select('id', { count: 'exact', head: true }).eq('org_id', a.orgId).eq('visual_id', a.visualId)
  if ((count ?? 0) >= TYPOLOGY_LIMITS.floorsPerPack) return fail(409, `A unit type can have up to ${TYPOLOGY_LIMITS.floorsPerPack} floors.`)
  const { data, error } = await db.from('unit_type_floors').insert({ org_id: a.orgId, visual_id: a.visualId, label, sort_order: count ?? 0 }).select('id').single()
  if (error || !data) return fail(409, 'This unit type already has a floor with that name.')
  return { ok: true, id: data.id as string }
}

export async function removeFloor(db: Db, a: { orgId: string; projectId: string; visualId: string; floorId: string }): Promise<{ ok: true } | Fail> {
  const f = await ownFloor(db, a.orgId, a.projectId, a.visualId, a.floorId)
  if (!f) return fail(404, 'Floor not found.')
  const { error } = await db.from('unit_type_floors').delete().eq('org_id', a.orgId).eq('id', a.floorId)
  if (error) return fail(409, 'The floor could not be removed.')
  const files = [f.plan_path, f.plan_mobile_path].filter((p): p is string => ownsGalleryPath(a.orgId, a.projectId, p))
  if (files.length) await db.storage.from(GALLERY_BUCKET).remove(files).then(swallow, swallow)
  return { ok: true }
}

/** Reads a plan the browser put in the hand-over folder, checks it is a real PNG/JPG/WebP, stores desktop + mobile WebP for the floor. */
export async function finishPlanUpload(db: Db, a: { orgId: string; projectId: string; profileId: string; visualId: string; floorId: string; path: string }): Promise<{ ok: true; width: number; height: number } | Fail> {
  const floor = await ownFloor(db, a.orgId, a.projectId, a.visualId, a.floorId)
  if (!floor) return fail(404, 'Floor not found.')
  if (!GALLERY_TMP_PATH.test(a.path) || !a.path.startsWith(`${galleryTmpDir(a.orgId)}/`)) return fail(400, 'The upload was not received. Please choose the picture again.')
  const bucket = db.storage.from(GALLERY_BUCKET)
  const { data: blob } = await bucket.download(a.path)
  await bucket.remove([a.path]).then(swallow, swallow)
  if (!blob) return fail(400, 'The upload was not received. Please choose the picture again.')
  if (blob.size > GALLERY_LIMITS.uploadBytes) return fail(413, 'The picture is larger than 16 MB.')
  let desktop: Buffer, mobile: Buffer, size: { width: number; height: number }
  try {
    const src = sharp(Buffer.from(await blob.arrayBuffer()), { limitInputPixels: GALLERY_LIMITS.maxInputPixels }).rotate()
    const meta = await src.metadata()
    if (!meta.format || !['png', 'jpeg', 'webp'].includes(meta.format) || !meta.width || !meta.height) return fail(415, 'Use a PNG, JPG or WebP picture.')
    const swap = !!meta.orientation && meta.orientation >= 5
    const sizes = planSizes(swap ? meta.height : meta.width, swap ? meta.width : meta.height)
    size = sizes.desktop
    desktop = await src.clone().resize({ width: sizes.desktop.width, height: sizes.desktop.height, fit: 'fill' }).webp({ quality: 84 }).toBuffer()
    mobile = await src.clone().resize({ width: sizes.mobile.width, height: sizes.mobile.height, fit: 'fill' }).webp({ quality: 76 }).toBuffer()
  } catch {
    return fail(415, 'The picture could not be read. Use a PNG, JPG or WebP picture.')
  }
  const names = planPaths(a.orgId, a.projectId, a.visualId, a.floorId, crypto.randomBytes(6).toString('hex'))
  const up1 = await bucket.upload(names.desktop, desktop, { contentType: 'image/webp', upsert: false })
  const up2 = await bucket.upload(names.mobile, mobile, { contentType: 'image/webp', upsert: false })
  if (up1.error || up2.error) { await bucket.remove([names.desktop, names.mobile]).then(swallow, swallow); return fail(500, 'The plan could not be stored. Try again.') }
  const { error } = await db.from('unit_type_floors').update({ plan_path: names.desktop, plan_mobile_path: names.mobile, plan_width: size.width, plan_height: size.height }).eq('org_id', a.orgId).eq('id', a.floorId)
  if (error) { await bucket.remove([names.desktop, names.mobile]).then(swallow, swallow); return fail(409, 'The plan could not be attached.') }
  const old = [floor.plan_path, floor.plan_mobile_path].filter((p): p is string => ownsGalleryPath(a.orgId, a.projectId, p))
  if (old.length) await bucket.remove(old).then(swallow, swallow)
  await audit(db, a.orgId, a.profileId, 'gallery.plan_set', a.visualId, { floor: a.floorId, width: size.width, height: size.height })
  return { ok: true, width: size.width, height: size.height }
}

/** Replaces a floor's Room Specifications with the submitted list. */
export async function setRooms(db: Db, a: { orgId: string; projectId: string; visualId: string; floorId: string; rooms: RoomInput[] }): Promise<{ ok: true } | Fail> {
  if (!(await ownFloor(db, a.orgId, a.projectId, a.visualId, a.floorId))) return fail(404, 'Floor not found.')
  const rows = normaliseRooms(a.rooms)
  if (!Array.isArray(rows)) return fail(422, rows.error)
  const { error: delErr } = await db.from('unit_type_rooms').delete().eq('org_id', a.orgId).eq('floor_id', a.floorId)
  if (delErr) return fail(409, 'The rooms could not be saved.')
  if (rows.length) {
    const { error } = await db.from('unit_type_rooms').insert(rows.map((r) => ({ ...r, org_id: a.orgId, floor_id: a.floorId })))
    if (error) return fail(409, 'The rooms could not be saved.')
  }
  return { ok: true }
}

/** Points units of this project at a pack (or clears it with null). Only live units of this workspace and project change. */
export async function assignUnits(db: Db, a: { orgId: string; projectId: string; profileId: string; visualId: string | null; unitIds: string[] }): Promise<{ ok: true; updated: number } | Fail> {
  if (a.visualId && !(await ownPack(db, a.orgId, a.projectId, a.visualId))) return fail(404, 'Unit type not found.')
  const { data, error } = await db.from('inventory_items_all').update({ visual_type_id: a.visualId }).eq('org_id', a.orgId).eq('project_id', a.projectId).is('deleted_at', null).in('id', a.unitIds).select('id')
  if (error) return fail(409, 'The units could not be updated.')
  await audit(db, a.orgId, a.profileId, 'gallery.units_assigned', a.visualId ?? a.projectId, { count: data?.length ?? 0, cleared: a.visualId === null })
  return { ok: true, updated: data?.length ?? 0 }
}

/** Signed links (10 minutes) for one floor's plan, only for paths inside this project's folder. */
export async function planUrls(db: Db, orgId: string, projectId: string, plan: PackFloor['plan']): Promise<{ desktop: string; mobile: string; width: number; height: number } | null> {
  if (!plan || !ownsGalleryPath(orgId, projectId, plan.path) || !ownsGalleryPath(orgId, projectId, plan.mobilePath)) return null
  const store = db.storage.from(GALLERY_BUCKET)
  const [d, m] = await Promise.all([store.createSignedUrl(plan.path, 600), store.createSignedUrl(plan.mobilePath, 600)])
  return d.data?.signedUrl && m.data?.signedUrl ? { desktop: d.data.signedUrl, mobile: m.data.signedUrl, width: plan.width, height: plan.height } : null
}

async function audit(db: Db, orgId: string, profileId: string, action: string, targetId: string, metadata: Record<string, unknown>) {
  await db.from('org_audit_logs').insert({ org_id: orgId, actor_kind: 'member', actor_profile_id: profileId, action, target_type: 'unit_type_visual', target_id: targetId, metadata }).then(swallow, swallow)
}

/** Every frame file of a turntable that sits inside this project's folder (nothing else is ever signed or removed). */
function frameFiles(orgId: string, projectId: string, prefix: string | null | undefined, count: number | null | undefined): string[] {
  if (!prefix || !count) return []
  return Array.from({ length: count }, (_, i) => frameName(prefix, i)).filter((p) => ownsGalleryPath(orgId, projectId, p))
}

/** Turns 24-36 uploaded pictures (in filename order) into a spin: each is checked, resized to at most 1280 px wide, stored as
 *  <prefix>-NN.webp, and the unit type switches to turntable view. A previous turntable's files are removed afterwards. */
export async function finishTurntable(db: Db, a: { orgId: string; projectId: string; profileId: string; visualId: string; items: { path: string; name: string }[] }): Promise<{ ok: true; frames: number } | Fail> {
  const pack = await ownPack(db, a.orgId, a.projectId, a.visualId)
  if (!pack) return fail(404, 'Unit type not found.')
  if (!validFrameCount(a.items.length)) return fail(422, `A turn-around needs ${TYPOLOGY_LIMITS.turntableFrames.min} to ${TYPOLOGY_LIMITS.turntableFrames.max} pictures; you chose ${a.items.length}.`)
  if (new Set(a.items.map((i) => i.path)).size !== a.items.length) return fail(400, 'The same upload was listed twice.')
  const ordered = [...a.items].sort((x, y) => naturalCompare(x.name, y.name))
  const bucket = db.storage.from(GALLERY_BUCKET)
  const prefix = turntablePrefix(a.orgId, a.projectId, a.visualId, crypto.randomBytes(6).toString('hex'))
  const written: string[] = []
  const cleanTmp = () => bucket.remove(ordered.map((i) => i.path)).then(swallow, swallow)
  let dims: { width: number; height: number } | null = null
  try {
    for (let i = 0; i < ordered.length; i++) {
      const path = ordered[i].path
      if (!GALLERY_TMP_PATH.test(path) || !path.startsWith(`${galleryTmpDir(a.orgId)}/`)) throw new Error('The upload was not received. Please choose the pictures again.')
      const { data: blob } = await bucket.download(path)
      if (!blob) throw new Error('One upload was not received. Please choose the pictures again.')
      if (blob.size > GALLERY_LIMITS.uploadBytes) throw new Error('A picture is larger than 16 MB.')
      const src = sharp(Buffer.from(await blob.arrayBuffer()), { limitInputPixels: GALLERY_LIMITS.maxInputPixels }).rotate()
      const meta = await src.metadata()
      if (!meta.format || !['png', 'jpeg', 'webp'].includes(meta.format) || !meta.width || !meta.height) throw new Error('Use PNG, JPG or WebP pictures.')
      const swap = !!meta.orientation && meta.orientation >= 5
      const w = swap ? meta.height : meta.width, h = swap ? meta.width : meta.height
      if (!dims) dims = { width: w, height: h }
      else if (Math.abs(w / h - dims.width / dims.height) > 0.02) throw new Error('All pictures of a turn-around must have the same shape.')
      const fit = TURNTABLE_MAX_PX >= dims.width ? dims : { width: TURNTABLE_MAX_PX, height: Math.round((TURNTABLE_MAX_PX * dims.height) / dims.width) }
      const buf = await src.resize({ width: fit.width, height: fit.height, fit: 'fill' }).webp({ quality: 78 }).toBuffer()
      const target = frameName(prefix, i)
      const up = await bucket.upload(target, buf, { contentType: 'image/webp', upsert: false })
      if (up.error) throw new Error('The frames could not be stored. Try again.')
      written.push(target)
    }
  } catch (e) {
    if (written.length) await bucket.remove(written).then(swallow, swallow)
    await cleanTmp()
    return fail(415, (e as Error).message || 'The pictures could not be read.')
  }
  const { data: prev } = await db.from('unit_type_visuals').select('frame_count, frames_prefix').eq('org_id', a.orgId).eq('id', a.visualId).maybeSingle()
  const { error } = await db.from('unit_type_visuals').update({ view_mode: 'turntable', frame_count: ordered.length, frames_prefix: prefix, updated_by: a.profileId, updated_at: new Date().toISOString() }).eq('org_id', a.orgId).eq('id', a.visualId)
  if (error) { await bucket.remove(written).then(swallow, swallow); await cleanTmp(); return fail(409, 'The turn-around could not be attached.') }
  await cleanTmp()
  const old = frameFiles(a.orgId, a.projectId, prev?.frames_prefix as string | null, prev?.frame_count as number | null)
  if (old.length) await bucket.remove(old).then(swallow, swallow)
  await audit(db, a.orgId, a.profileId, 'gallery.turntable_set', a.visualId, { frames: ordered.length })
  return { ok: true, frames: ordered.length }
}

/** Back to the floor-plan view; the turntable's files are removed. */
export async function clearTurntable(db: Db, a: { orgId: string; projectId: string; profileId: string; visualId: string }): Promise<{ ok: true } | Fail> {
  if (!(await ownPack(db, a.orgId, a.projectId, a.visualId))) return fail(404, 'Unit type not found.')
  const { data: prev } = await db.from('unit_type_visuals').select('frame_count, frames_prefix').eq('org_id', a.orgId).eq('id', a.visualId).maybeSingle()
  const { error } = await db.from('unit_type_visuals').update({ view_mode: 'plan', frame_count: null, frames_prefix: null, updated_by: a.profileId, updated_at: new Date().toISOString() }).eq('org_id', a.orgId).eq('id', a.visualId)
  if (error) return fail(409, 'The turn-around could not be removed.')
  const old = frameFiles(a.orgId, a.projectId, prev?.frames_prefix as string | null, prev?.frame_count as number | null)
  if (old.length) await db.storage.from(GALLERY_BUCKET).remove(old).then(swallow, swallow)
  await audit(db, a.orgId, a.profileId, 'gallery.turntable_cleared', a.visualId, {})
  return { ok: true }
}

/** Signed links (10 minutes) for a turntable's frames, in order. Null when any frame cannot be signed. */
export async function turntableUrls(db: Db, orgId: string, projectId: string, prefix: string | null, count: number | null): Promise<string[] | null> {
  const files = frameFiles(orgId, projectId, prefix, count)
  if (!count || files.length !== count) return null
  const { data } = await db.storage.from(GALLERY_BUCKET).createSignedUrls(files, 600)
  const urls = (data ?? []).map((d) => d.signedUrl).filter((u): u is string => !!u)
  return urls.length === count ? urls : null
}
