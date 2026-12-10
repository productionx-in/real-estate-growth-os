// lib/plots/nudge.ts — move and scale a whole block of plots at once (Plot Map Studio fallback when a draft sits a hair
// off its picture). Pure. Coordinates are fractions of the page (0–1, y down). Scaling is about the centre of the block's
// bounding box, then the offset is added; every corner is clamped to the page. Rectangles stay rectangles.
import { round6, type Pt } from '@/lib/plots/geometry'

export interface Nudge {
  /** Offset as a fraction of the page width/height (0.01 = 1 %). */
  dx: number; dy: number
  /** Scale factors (1 = unchanged). */
  sx: number; sy: number
}
export const NO_NUDGE: Nudge = { dx: 0, dy: 0, sx: 1, sy: 1 }
export const NUDGE_LIMITS = { scaleMin: 0.5, scaleMax: 2, offsetMax: 0.5 } as const

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const finite = (v: number, d: number) => (Number.isFinite(v) ? v : d)

/** The change cleaned up: finite numbers, scale and offset inside the limits. */
export function cleanNudge(n: Partial<Nudge>): Nudge {
  const lim = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  return {
    dx: lim(finite(n.dx ?? 0, 0), -NUDGE_LIMITS.offsetMax, NUDGE_LIMITS.offsetMax), dy: lim(finite(n.dy ?? 0, 0), -NUDGE_LIMITS.offsetMax, NUDGE_LIMITS.offsetMax),
    sx: lim(finite(n.sx ?? 1, 1), NUDGE_LIMITS.scaleMin, NUDGE_LIMITS.scaleMax), sy: lim(finite(n.sy ?? 1, 1), NUDGE_LIMITS.scaleMin, NUDGE_LIMITS.scaleMax),
  }
}

export function blockCentre(shapes: { points: Pt[] }[]): Pt | null {
  let a = 1, b = 1, c = 0, d = 0, any = false
  for (const s of shapes) for (const [x, y] of s.points) { any = true; a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y) }
  return any ? [(a + c) / 2, (b + d) / 2] : null
}

/** A copy of the shapes, moved and scaled. Shapes themselves are never mutated. */
export function nudgeShapes<T extends { points: Pt[] }>(shapes: T[], change: Partial<Nudge>, centre: Pt | null = blockCentre(shapes)): T[] {
  const n = cleanNudge(change)
  if (!centre || (n.dx === 0 && n.dy === 0 && n.sx === 1 && n.sy === 1)) return shapes
  const [cx, cy] = centre
  return shapes.map((s) => ({ ...s, points: s.points.map(([x, y]): Pt => [round6(clamp01(cx + (x - cx) * n.sx + n.dx)), round6(clamp01(cy + (y - cy) * n.sy + n.dy))]) }))
}
