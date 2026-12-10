// lib/plots/tour-server.ts — the 360° tour's server side (service client; every caller has already passed gatePlotMapWrite,
// the team page's workspace check, or — for the public page — resolved the project from a published microsite slug).
// Panorama upload → 2:1 WebP derivatives (≤4096 / ≤2048 px) in the private gallery-assets bucket, signed links for display.
import crypto from 'node:crypto'
import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import { GALLERY_BUCKET, GALLERY_LIMITS, GALLERY_TMP_PATH, galleryTmpDir, ownsGalleryPath } from '@/lib/plots/gallery'
import { TOUR_LIMITS, canAddScene, isEquirect, panoPaths, panoSizes, validSceneName } from '@/lib/plots/tour'

type Db = SupabaseClient
type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

export interface TourScene { id: string; name: string; path: string; mobilePath: string; width: number; height: number }
export interface Tour { isPublic: boolean; scenes: TourScene[] }
export interface TourSceneUrl { id: string; name: string; desktop: string; mobile: string }

type SceneRow = { id: string; name: string; pano_path: string; pano_mobile_path: string; width: number; height: number }

export async function getTour(db: Db, orgId: string, projectId: string): Promise<Tour> {
  const [s, g] = await Promise.all([
    db.from('gallery_tour_scenes').select('id, name, pano_path, pano_mobile_path, width, height').eq('org_id', orgId).eq('project_id', projectId).order('sort_order').order('created_at'),
    db.from('project_gallery').select('tour_public').eq('org_id', orgId).eq('project_id', projectId).maybeSingle(),
  ])
  const scenes = ((s.data ?? []) as SceneRow[]).map((r) => ({ id: r.id, name: r.name, path: r.pano_path, mobilePath: r.pano_mobile_path, width: r.width, height: r.height }))
  return { isPublic: !!(g.data as { tour_public?: boolean } | null)?.tour_public, scenes }
}

/** Takes the uploaded panorama, checks it is a real 2:1 image, stores a desktop and a mobile WebP and adds the scene. */
export async function addScene(db: Db, a: { orgId: string; projectId: string; profileId: string; path: string; name: string }): Promise<{ ok: true; id: string } | Fail> {
  const name = validSceneName(a.name)
  if (!name) return fail(400, `Give the scene a name of up to ${TOUR_LIMITS.nameMax} characters.`)
  if (!GALLERY_TMP_PATH.test(a.path) || !a.path.startsWith(`${galleryTmpDir(a.orgId)}/`)) return fail(400, 'The upload was not received. Please choose the picture again.')
  const { count } = await db.from('gallery_tour_scenes').select('id', { count: 'exact', head: true }).eq('org_id', a.orgId).eq('project_id', a.projectId)
  if (!canAddScene(count ?? 0)) return fail(409, `A tour holds up to ${TOUR_LIMITS.maxScenes} scenes.`)
  const bucket = db.storage.from(GALLERY_BUCKET)
  const { data: blob } = await bucket.download(a.path)
  await bucket.remove([a.path]).then(() => undefined, () => undefined)
  if (!blob) return fail(400, 'The upload was not received. Please choose the picture again.')
  if (blob.size > GALLERY_LIMITS.uploadBytes) return fail(413, 'The picture is larger than 16 MB.')
  let desktop: Buffer, mobile: Buffer, size: { width: number; height: number }
  try {
    const src = sharp(Buffer.from(await blob.arrayBuffer()), { limitInputPixels: GALLERY_LIMITS.maxInputPixels }).rotate()
    const meta = await src.metadata()
    if (!meta.format || !['png', 'jpeg', 'webp'].includes(meta.format) || !meta.width || !meta.height) return fail(415, 'Use a PNG, JPG or WebP picture.')
    if (!isEquirect(meta.width, meta.height)) return fail(422, `A 360° picture must be twice as wide as it is tall (2:1) and at least ${TOUR_LIMITS.minWidth} px wide.`)
    const sizes = panoSizes(meta.width, meta.height)
    size = sizes.desktop
    // WebP only, metadata stripped (no GPS or camera data leaves in a buyer-facing picture).
    desktop = await src.clone().resize({ width: sizes.desktop.width, height: sizes.desktop.height, fit: 'fill' }).webp({ quality: 80 }).toBuffer()
    mobile = await src.clone().resize({ width: sizes.mobile.width, height: sizes.mobile.height, fit: 'fill' }).webp({ quality: 72 }).toBuffer()
  } catch {
    return fail(415, 'The picture could not be read. Use a PNG, JPG or WebP picture.')
  }
  const names = panoPaths(a.orgId, a.projectId, crypto.randomBytes(6).toString('hex'))
  const up1 = await bucket.upload(names.desktop, desktop, { contentType: 'image/webp', upsert: false })
  const up2 = await bucket.upload(names.mobile, mobile, { contentType: 'image/webp', upsert: false })
  if (up1.error || up2.error) { await bucket.remove([names.desktop, names.mobile]).then(() => undefined, () => undefined); return fail(500, 'The scene could not be stored. Try again.') }
  const { data, error } = await db.from('gallery_tour_scenes').insert({
    org_id: a.orgId, project_id: a.projectId, name, pano_path: names.desktop, pano_mobile_path: names.mobile, width: size.width, height: size.height, sort_order: count ?? 0, created_by: a.profileId,
  }).select('id').single()
  if (error || !data) { await bucket.remove([names.desktop, names.mobile]).then(() => undefined, () => undefined); return fail(409, 'The scene could not be added.') }
  await audit(db, a.orgId, a.profileId, 'gallery.tour_scene_added', a.projectId, { scene: data.id })
  return { ok: true, id: (data as { id: string }).id }
}

export async function removeScene(db: Db, a: { orgId: string; projectId: string; profileId: string; sceneId: string }): Promise<{ ok: true } | Fail> {
  const { data } = await db.from('gallery_tour_scenes').select('id, pano_path, pano_mobile_path').eq('org_id', a.orgId).eq('project_id', a.projectId).eq('id', a.sceneId).maybeSingle()
  if (!data) return fail(404, 'That scene no longer exists.')
  const r = data as { pano_path: string; pano_mobile_path: string }
  const { error } = await db.from('gallery_tour_scenes').delete().eq('org_id', a.orgId).eq('project_id', a.projectId).eq('id', a.sceneId)
  if (error) return fail(409, 'The scene could not be removed.')
  const own = [r.pano_path, r.pano_mobile_path].filter((p) => ownsGalleryPath(a.orgId, a.projectId, p))
  if (own.length) await db.storage.from(GALLERY_BUCKET).remove(own).then(() => undefined, () => undefined)
  await audit(db, a.orgId, a.profileId, 'gallery.tour_scene_removed', a.projectId, { scene: a.sceneId })
  return { ok: true }
}

/** Publish or unpublish the public /p/<slug>/tour page. Needs at least one scene to publish. */
export async function setTourPublic(db: Db, a: { orgId: string; projectId: string; profileId: string; published: boolean }): Promise<{ ok: true } | Fail> {
  if (a.published) {
    const { count } = await db.from('gallery_tour_scenes').select('id', { count: 'exact', head: true }).eq('org_id', a.orgId).eq('project_id', a.projectId)
    if (!count) return fail(409, 'Add at least one 360° scene before publishing the tour.')
  }
  const { error } = await db.from('project_gallery').upsert({ project_id: a.projectId, org_id: a.orgId, tour_public: a.published, updated_by: a.profileId }, { onConflict: 'project_id' })
  if (error) return fail(409, 'The tour setting could not be saved.')
  await audit(db, a.orgId, a.profileId, a.published ? 'gallery.tour_published' : 'gallery.tour_unpublished', a.projectId, {})
  return { ok: true }
}

/** Signed links (1 hour) for each scene, only for paths inside this project's folder. */
export async function sceneUrls(db: Db, orgId: string, projectId: string, scenes: TourScene[]): Promise<TourSceneUrl[]> {
  const store = db.storage.from(GALLERY_BUCKET)
  const out: TourSceneUrl[] = []
  for (const s of scenes) {
    if (!ownsGalleryPath(orgId, projectId, s.path) || !ownsGalleryPath(orgId, projectId, s.mobilePath)) continue
    const [d, m] = await Promise.all([store.createSignedUrl(s.path, 3600), store.createSignedUrl(s.mobilePath, 3600)])
    if (d.data?.signedUrl && m.data?.signedUrl) out.push({ id: s.id, name: s.name, desktop: d.data.signedUrl, mobile: m.data.signedUrl })
  }
  return out
}

async function audit(db: Db, orgId: string, profileId: string, action: string, projectId: string, metadata: Record<string, unknown>) {
  await db.from('org_audit_logs').insert({ org_id: orgId, actor_kind: 'member', actor_profile_id: profileId, action, target_type: 'project_gallery', target_id: projectId, metadata }).then(() => undefined, () => undefined)
}
