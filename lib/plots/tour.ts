// lib/plots/tour.ts — the 360° tour's pure rules (no I/O): panorama shape and size limits, the desktop/mobile derivatives,
// scene naming and storage paths. Panoramas are equirectangular (2:1); files live in the private gallery-assets bucket
// and only paths and sizes are stored in Postgres (20260144).
import { GALLERY_LIMITS, fitWithin } from './gallery'

export const TOUR_LIMITS = {
  /** Scenes per project. */
  maxScenes: 12,
  /** Smallest panorama accepted (long side) — anything smaller looks blurry when zoomed. */
  minWidth: 2048,
  /** Desktop derivative: width of the 2:1 image. */
  desktopWidth: 4096,
  /** Mobile derivative: width of the 2:1 image (≤2048 px, keeps a mid-range Android smooth). */
  mobileWidth: 2048,
  /** Allowed deviation from a true 2:1 shape. */
  ratioTolerance: 0.05,
  nameMax: 60,
} as const

/** Is this an equirectangular panorama (width ≈ 2 × height) of usable size? */
export function isEquirect(width: number, height: number): boolean {
  if (!width || !height || width < TOUR_LIMITS.minWidth) return false
  return Math.abs(width / height - 2) / 2 <= TOUR_LIMITS.ratioTolerance
}

/** The two derivatives a panorama is stored as: 2:1, never enlarged. */
export function panoSizes(width: number, height: number) {
  const d = fitWithin(width, height, TOUR_LIMITS.desktopWidth)
  const m = fitWithin(width, height, TOUR_LIMITS.mobileWidth)
  return { desktop: { width: d.width, height: Math.max(1, Math.round(d.width / 2)) }, mobile: { width: m.width, height: Math.max(1, Math.round(m.width / 2)) } }
}

export function validSceneName(name: string): string | null {
  const t = name.replace(/\s+/g, ' ').trim()
  return t.length >= 1 && t.length <= TOUR_LIMITS.nameMax ? t : null
}

export function panoPaths(orgId: string, projectId: string, stamp: string) {
  const dir = `${orgId}/${projectId}`
  return { desktop: `${dir}/pano-${stamp}.webp`, mobile: `${dir}/pano-${stamp}-m.webp` }
}

export const canAddScene = (count: number) => count < TOUR_LIMITS.maxScenes

/** Which derivative a screen of this width (CSS px) loads. */
export const pickPano = (screenWidth: number) => (screenWidth <= GALLERY_LIMITS.mobileMaxWidth ? 'mobile' : 'desktop') as 'mobile' | 'desktop'

/** A tap, not a drag: pointer moved less than 6 px between down and up. */
export const TAP_MAX_MOVE_PX = 6
export const isTap = (dx: number, dy: number) => Math.hypot(dx, dy) < TAP_MAX_MOVE_PX
