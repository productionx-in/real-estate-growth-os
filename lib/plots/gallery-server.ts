// lib/plots/gallery-server.ts — the Virtual Sales Gallery's server side (service client; every caller has already
// passed gatePlotMapWrite / the page's workspace check). Settings row per project, aerial upload → WebP derivatives
// (≤4096 px desktop, ≤2048 px mobile) in the private gallery-assets bucket, short-lived signed links for display.
import crypto from 'node:crypto'
import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import { GALLERY_BUCKET, GALLERY_LIMITS, GALLERY_TMP_PATH, aerialFits, aerialPaths, aerialSizes, galleryTmpDir, ownsGalleryPath } from '@/lib/plots/gallery'

type Db = SupabaseClient
type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })
const HOUR_MS = 60 * 60 * 1000

export interface GallerySettings {
  enabled: boolean
  aerial: { path: string; mobilePath: string; width: number; height: number } | null
}
const COLUMNS = 'project_id, org_id, enabled, aerial_path, aerial_mobile_path, aerial_width, aerial_height'
type Row = { enabled: boolean; aerial_path: string | null; aerial_mobile_path: string | null; aerial_width: number | null; aerial_height: number | null }
const toSettings = (r: Row | null): GallerySettings => ({
  enabled: !!r?.enabled,
  aerial: r?.aerial_path && r.aerial_mobile_path && r.aerial_width && r.aerial_height ? { path: r.aerial_path, mobilePath: r.aerial_mobile_path, width: r.aerial_width, height: r.aerial_height } : null,
})

export async function getGallerySettings(db: Db, orgId: string, projectId: string): Promise<GallerySettings> {
  const { data } = await db.from('project_gallery').select(COLUMNS).eq('org_id', orgId).eq('project_id', projectId).maybeSingle()
  return toSettings(data as Row | null)
}

/** The tab shows when the workspace switched it on for this project, or an aerial already exists. */
export const galleryVisible = (g: GallerySettings) => g.enabled || !!g.aerial

export async function setGalleryEnabled(db: Db, a: { orgId: string; projectId: string; profileId: string; enabled: boolean }): Promise<{ ok: true } | Fail> {
  const { error } = await db.from('project_gallery').upsert({ project_id: a.projectId, org_id: a.orgId, enabled: a.enabled, updated_by: a.profileId }, { onConflict: 'project_id' })
  if (error) return fail(409, 'The gallery setting could not be saved.')
  await audit(db, a.orgId, a.profileId, a.enabled ? 'gallery.enabled' : 'gallery.disabled', a.projectId, {})
  return { ok: true }
}

/** A one-time signed URL for the browser to put the picture in the bucket's hand-over folder (the host caps request bodies at 4.5 MB). */
export async function startAerialUpload(db: Db, orgId: string): Promise<{ path: string; token: string } | null> {
  const bucket = db.storage.from(GALLERY_BUCKET)
  const dir = galleryTmpDir(orgId)
  const { data: old } = await bucket.list(dir, { limit: 100 })
  const stale = (old ?? []).filter((o) => o.created_at && Date.now() - new Date(o.created_at).getTime() > HOUR_MS).map((o) => `${dir}/${o.name}`)
  if (stale.length) await bucket.remove(stale)
  const p = `${dir}/${crypto.randomUUID()}`
  const { data, error } = await bucket.createSignedUploadUrl(p)
  return error || !data ? null : { path: p, token: data.token }
}

/** Takes the uploaded picture, checks it is a real image of the live map's shape, stores a desktop and a mobile WebP. */
export async function finishAerialUpload(db: Db, a: { orgId: string; projectId: string; profileId: string; path: string; page: { width: number; height: number } | null }): Promise<{ ok: true; width: number; height: number } | Fail> {
  if (!GALLERY_TMP_PATH.test(a.path) || !a.path.startsWith(`${galleryTmpDir(a.orgId)}/`)) return fail(400, 'The upload was not received. Please choose the picture again.')
  if (!a.page) return fail(409, 'Publish the plot map first: the aerial must line up with its outlines.')
  const bucket = db.storage.from(GALLERY_BUCKET)
  const { data: blob } = await bucket.download(a.path)
  await bucket.remove([a.path]).then(() => undefined, () => undefined)
  if (!blob) return fail(400, 'The upload was not received. Please choose the picture again.')
  if (blob.size > GALLERY_LIMITS.uploadBytes) return fail(413, 'The picture is larger than 16 MB.')
  let desktop: Buffer, mobile: Buffer, size: { width: number; height: number }
  try {
    const bytes = Buffer.from(await blob.arrayBuffer())
    const src = sharp(bytes, { limitInputPixels: GALLERY_LIMITS.maxInputPixels }).rotate()
    const meta = await src.metadata()
    if (!meta.format || !['png', 'jpeg', 'webp'].includes(meta.format) || !meta.width || !meta.height) return fail(415, 'Use a PNG, JPG or WebP picture.')
    const swap = !!meta.orientation && meta.orientation >= 5
    const w = swap ? meta.height : meta.width, h = swap ? meta.width : meta.height
    if (!aerialFits(a.page, { width: w, height: h })) return fail(422, `The aerial must have the map’s shape (${a.page.width} × ${a.page.height}, within 2%). Render it from the same top view.`)
    const sizes = aerialSizes(w, h)
    size = sizes.desktop
    // WebP only, metadata stripped (no GPS or camera data leaves in a buyer-facing picture).
    desktop = await src.clone().resize({ width: sizes.desktop.width, height: sizes.desktop.height, fit: 'fill' }).webp({ quality: 82 }).toBuffer()
    mobile = await src.clone().resize({ width: sizes.mobile.width, height: sizes.mobile.height, fit: 'fill' }).webp({ quality: 74 }).toBuffer()
  } catch {
    return fail(415, 'The picture could not be read. Use a PNG, JPG or WebP picture.')
  }
  const prev = await getGallerySettings(db, a.orgId, a.projectId)
  const names = aerialPaths(a.orgId, a.projectId, crypto.randomBytes(6).toString('hex'))
  const up1 = await bucket.upload(names.desktop, desktop, { contentType: 'image/webp', upsert: false })
  const up2 = await bucket.upload(names.mobile, mobile, { contentType: 'image/webp', upsert: false })
  if (up1.error || up2.error) { await bucket.remove([names.desktop, names.mobile]).then(() => undefined, () => undefined); return fail(500, 'The aerial could not be stored. Try again.') }
  const { error } = await db.from('project_gallery').upsert({
    project_id: a.projectId, org_id: a.orgId, aerial_path: names.desktop, aerial_mobile_path: names.mobile, aerial_width: size.width, aerial_height: size.height, updated_by: a.profileId,
  }, { onConflict: 'project_id' })
  if (error) { await bucket.remove([names.desktop, names.mobile]).then(() => undefined, () => undefined); return fail(409, 'The aerial could not be attached.') }
  if (prev.aerial) await bucket.remove([prev.aerial.path, prev.aerial.mobilePath]).then(() => undefined, () => undefined)
  await audit(db, a.orgId, a.profileId, 'gallery.aerial_set', a.projectId, { width: size.width, height: size.height })
  return { ok: true, width: size.width, height: size.height }
}

export async function removeAerial(db: Db, a: { orgId: string; projectId: string; profileId: string }): Promise<{ ok: true } | Fail> {
  const prev = await getGallerySettings(db, a.orgId, a.projectId)
  if (!prev.aerial) return { ok: true }
  const { error } = await db.from('project_gallery').update({ aerial_path: null, aerial_mobile_path: null, aerial_width: null, aerial_height: null, updated_by: a.profileId }).eq('org_id', a.orgId).eq('project_id', a.projectId)
  if (error) return fail(409, 'The aerial could not be removed.')
  const own = [prev.aerial.path, prev.aerial.mobilePath].filter((p) => ownsGalleryPath(a.orgId, a.projectId, p))
  if (own.length) await db.storage.from(GALLERY_BUCKET).remove(own).then(() => undefined, () => undefined)
  await audit(db, a.orgId, a.profileId, 'gallery.aerial_removed', a.projectId, {})
  return { ok: true }
}

/** Signed links (10 minutes) for the desktop and mobile aerial, only for paths inside this project's folder. */
export async function aerialUrls(db: Db, orgId: string, projectId: string, g: GallerySettings): Promise<{ desktop: string; mobile: string; width: number; height: number } | null> {
  if (!g.aerial || !ownsGalleryPath(orgId, projectId, g.aerial.path) || !ownsGalleryPath(orgId, projectId, g.aerial.mobilePath)) return null
  const store = db.storage.from(GALLERY_BUCKET)
  const [d, m] = await Promise.all([store.createSignedUrl(g.aerial.path, 600), store.createSignedUrl(g.aerial.mobilePath, 600)])
  if (!d.data?.signedUrl || !m.data?.signedUrl) return null
  return { desktop: d.data.signedUrl, mobile: m.data.signedUrl, width: g.aerial.width, height: g.aerial.height }
}

async function audit(db: Db, orgId: string, profileId: string, action: string, projectId: string, metadata: Record<string, unknown>) {
  await db.from('org_audit_logs').insert({ org_id: orgId, actor_kind: 'member', actor_profile_id: profileId, action, target_type: 'project_gallery', target_id: projectId, metadata }).then(() => undefined, () => undefined)
}
