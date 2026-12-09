// lib/plots/gallery.ts — the Virtual Sales Gallery's pure rules (no I/O): image limits, how an uploaded aerial is
// sized into a desktop and a mobile derivative, which one a screen gets, and the status colours buyers read.
// Images are never stored in Postgres: only paths and sizes (20260142); the files live in the private gallery-assets bucket.
export const GALLERY_BUCKET = 'gallery-assets'
export const GALLERY_LIMITS = {
  /** Largest upload accepted (the bucket enforces the same). */
  uploadBytes: 16 * 1024 * 1024,
  /** Desktop / iPad / TV derivative: long side, WebP. */
  desktopPx: 4096,
  /** Mobile derivative: long side, WebP — keeps a mid-range Android at 60 fps. */
  mobilePx: 2048,
  /** Screens up to this width (CSS px) get the mobile derivative. */
  mobileMaxWidth: 768,
  /** The aerial must have the live map's page shape, so each outline sits on its plot. */
  aspectTolerance: 0.02,
  /** Reject absurd inputs before decoding (decompression-bomb guard). */
  maxInputPixels: 20_000 * 20_000,
} as const

/** Long side capped, aspect kept, never enlarged. */
export function fitWithin(width: number, height: number, maxSide: number): { width: number; height: number } {
  const k = Math.min(1, maxSide / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
}

/** The two derivatives a gallery aerial is stored as. */
export function aerialSizes(width: number, height: number) {
  return { desktop: fitWithin(width, height, GALLERY_LIMITS.desktopPx), mobile: fitWithin(width, height, GALLERY_LIMITS.mobilePx) }
}

/** Is the aerial's shape close enough to the live map's page to sit under its outlines 1:1? */
export function aerialFits(page: { width: number; height: number }, img: { width: number; height: number }): boolean {
  if (!page.width || !page.height || !img.width || !img.height) return false
  const a = page.width / page.height, b = img.width / img.height
  return Math.abs(a - b) / a <= GALLERY_LIMITS.aspectTolerance
}

/** Which derivative a screen of this width (CSS px) should load. */
export function pickAerial<T>(screenWidth: number, desktop: T, mobile: T | null): T {
  return mobile && screenWidth <= GALLERY_LIMITS.mobileMaxWidth ? mobile : desktop
}

/** The aerial's storage folder and file names: <org>/<project>/<file>. A new upload gets a new name (cache-safe). */
export function aerialPaths(orgId: string, projectId: string, stamp: string) {
  const dir = `${orgId}/${projectId}`
  return { desktop: `${dir}/aerial-${stamp}.webp`, mobile: `${dir}/aerial-${stamp}-m.webp` }
}
/** A path the gallery may sign or delete for this project — nothing outside its own folder. */
export function ownsGalleryPath(orgId: string, projectId: string, p: string | null | undefined): boolean {
  return !!p && p.startsWith(`${orgId}/${projectId}/`) && !p.includes('..') && /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[A-Za-z0-9_.-]{1,80}$/.test(p)
}

/** The temporary hand-over folder a browser uploads into before the server validates and converts the file. */
export const galleryTmpDir = (orgId: string) => `tmp/${orgId}`
export const GALLERY_TMP_PATH = /^tmp\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/
