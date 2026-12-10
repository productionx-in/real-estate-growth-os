// lib/plots/warp.ts — straightening a photographed or skewed layout (pure: no network, no sharp). Staff mark the parcel's
// four corners on the picture (top-left, top-right, bottom-right, bottom-left); the picture is warped so that quadrilateral
// becomes an upright rectangle. Every later step (cells, AI tiles, outlines, the stored page) works on that rectangle, so
// shapes and picture stay in one [0..1] space.
import type { Pt } from './geometry'
import type { Raster } from './cells'

export type Quad = [Pt, Pt, Pt, Pt]

/** Staff's four corners as fractions (TL, TR, BR, BL), or null if missing, out of the picture, crossed or too small. */
export function parseQuad(raw: unknown): Quad | null {
  let v: unknown = raw
  if (typeof raw === 'string') { if (!raw.trim()) return null; try { v = JSON.parse(raw) } catch { return null } }
  if (!Array.isArray(v) || v.length !== 4) return null
  const q: Pt[] = []
  for (const p of v) {
    if (!Array.isArray(p) || p.length !== 2 || !p.every((n) => typeof n === 'number' && Number.isFinite(n))) return null
    q.push([Math.round(Math.min(1, Math.max(0, p[0])) * 1e6) / 1e6, Math.round(Math.min(1, Math.max(0, p[1])) * 1e6) / 1e6])
  }
  return isConvexQuad(q as Quad) && quadArea(q as Quad) >= 0.05 ? (q as Quad) : null
}

const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
/** Corners in order around a convex shape, turning the same way at each corner (y down: clockwise on screen). */
export function isConvexQuad(q: Quad): boolean {
  const s = [0, 1, 2, 3].map((i) => cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4]))
  return s.every((v) => v > 0) // TL→TR→BR→BL with y down is clockwise on screen: positive cross products
}
export const quadArea = (q: Quad) => Math.abs(cross(q[0], q[1], q[2]) + cross(q[0], q[2], q[3])) / 2

/** Output size in pixels for a quad on a W×H picture: the longer of each pair of opposite edges, capped on the long side. */
export function warpSize(q: Quad, W: number, H: number, cap = 3600): { width: number; height: number } {
  const px = q.map(([x, y]) => [x * W, y * H] as Pt)
  const d = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])
  let w = Math.max(d(px[0], px[1]), d(px[3], px[2])), h = Math.max(d(px[0], px[3]), d(px[1], px[2]))
  const k = Math.min(1, cap / Math.max(w, h))
  w = Math.max(16, Math.round(w * k)); h = Math.max(16, Math.round(h * k))
  return { width: w, height: h }
}

/** The 3×3 homography (row-major, h33 = 1) that maps the unit square's corners (0,0),(1,0),(1,1),(0,1) to the quad's. */
export function squareToQuad(q: Quad): number[] {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3
  let g = 0, h = 0
  if (Math.abs(sx) > 1e-12 || Math.abs(sy) > 1e-12) {
    const den = dx1 * dy2 - dx2 * dy1
    g = (sx * dy2 - dx2 * sy) / den
    h = (dx1 * sy - sx * dy1) / den
  }
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1]
}
export function applyH(m: number[], u: number, v: number): Pt {
  const w = m[6] * u + m[7] * v + m[8]
  return [(m[0] * u + m[1] * v + m[2]) / w, (m[3] * u + m[4] * v + m[5]) / w]
}

/** Warp a raster so the quad (fractions of it) fills an upright out.width × out.height picture. Bilinear; outside is white. */
export function warpQuad(r: Raster, q: Quad, out: { width: number; height: number }): Raster {
  const { data, width: W, height: H, channels: C } = r
  const m = squareToQuad(q.map(([x, y]) => [x * W, y * H]) as Quad)
  const OW = out.width, OH = out.height
  const res = new Uint8Array(OW * OH * C).fill(255)
  for (let j = 0; j < OH; j++) {
    const v = (j + 0.5) / OH
    for (let i = 0; i < OW; i++) {
      const [sx, sy] = applyH(m, (i + 0.5) / OW, v)
      const x = sx - 0.5, y = sy - 0.5
      if (x < 0 || y < 0 || x > W - 1 || y > H - 1) continue
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi
      const xn = Math.min(W - 1, xi + 1), yn = Math.min(H - 1, yi + 1)
      const a = (yi * W + xi) * C, b = (yi * W + xn) * C, c = (yn * W + xi) * C, d = (yn * W + xn) * C, o = (j * OW + i) * C
      for (let k = 0; k < C; k++) {
        res[o + k] = Math.round((data[a + k] * (1 - fx) + data[b + k] * fx) * (1 - fy) + (data[c + k] * (1 - fx) + data[d + k] * fx) * fy)
      }
    }
  }
  return { data: res, width: OW, height: OH, channels: C }
}
