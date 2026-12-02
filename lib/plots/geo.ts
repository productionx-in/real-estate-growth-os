// lib/plots/geo.ts — pinning a plot layout to the ground. Three corners of the drawing's viewBox (top-left, top-right,
// bottom-left) are tied to latitude/longitude; the drawing is placed on the satellite map by the affine transform that
// carries those three points — so rotation, scale and skew of a real site are all covered. Pure (tests/plot-geo.test.mjs).
export type LatLng = [number, number]
export interface GeoCorners { tl: LatLng; tr: LatLng; bl: LatLng }

const okLatLng = (v: unknown): v is LatLng => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) && Math.abs(v[0]) <= 90 && Math.abs(v[1]) <= 180

export function cleanCorners(v: unknown): GeoCorners | null {
  if (!v || typeof v !== 'object') return null
  const c = v as Record<string, unknown>
  if (!okLatLng(c.tl) || !okLatLng(c.tr) || !okLatLng(c.bl)) return null
  const round = (p: LatLng): LatLng => [Math.round(p[0] * 1e7) / 1e7, Math.round(p[1] * 1e7) / 1e7]
  // Degenerate (the three corners on one line) cannot place a drawing.
  const cross = (c.tr[0] - c.tl[0]) * (c.bl[1] - c.tl[1]) - (c.tr[1] - c.tl[1]) * (c.bl[0] - c.tl[0])
  if (Math.abs(cross) < 1e-12) return null
  return { tl: round(c.tl), tr: round(c.tr), bl: round(c.bl) }
}

/** A starting placement: the drawing's aspect ratio, about `widthM` metres wide, centred on the site, north up. */
export function defaultCorners(center: LatLng, viewBox: string, widthM = 300): GeoCorners {
  const [, , w, h] = viewBox.split(/[\s,]+/).map(Number)
  const ratio = w > 0 && h > 0 ? h / w : 0.75
  const dLat = (m: number) => m / 111_320
  const dLng = (m: number) => m / (111_320 * Math.cos((center[0] * Math.PI) / 180))
  const halfW = widthM / 2, halfH = (widthM * ratio) / 2
  return {
    tl: [center[0] + dLat(halfH), center[1] - dLng(halfW)],
    tr: [center[0] + dLat(halfH), center[1] + dLng(halfW)],
    bl: [center[0] - dLat(halfH), center[1] - dLng(halfW)],
  }
}

/** The CSS matrix that maps the drawing (viewBox units, origin at its top-left) onto screen points of the three
 *  corners. a/b: the x axis per drawing unit, c/d: the y axis per drawing unit, e/f: where the top-left lands. */
export function affineFor(viewBox: string, p: { tl: { x: number; y: number }; tr: { x: number; y: number }; bl: { x: number; y: number } }) {
  const [, , w, h] = viewBox.split(/[\s,]+/).map(Number)
  return { a: (p.tr.x - p.tl.x) / w, b: (p.tr.y - p.tl.y) / w, c: (p.bl.x - p.tl.x) / h, d: (p.bl.y - p.tl.y) / h, e: p.tl.x, f: p.tl.y }
}
