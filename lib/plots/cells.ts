// lib/plots/cells.ts — deterministic plot-cell detection on a layout picture (pure: no network, no sharp).
// A plot on a drawn layout is a closed cell between dark lines. This finds those cells by connected-component labelling
// of the non-line pixels on the high-resolution raster, so the outlines sit exactly on the drawn borders and cannot
// overlap or drift. Green fills (parks, open space) are never plots; roads, the outside of the site and anything far
// bigger or thinner than the typical plot are set aside. The AI is only used afterwards, to READ the numbers
// (lib/plots/vision.ts). Corners are returned as fractions of the picture (0–1, y down), the same space the editor uses.
import { area, type Pt } from './geometry'

export interface Raster { data: Uint8Array | Uint8ClampedArray; width: number; height: number; channels: 1 | 3 | 4 }

export type CellKind = 'plot' | 'park' | 'road' | 'oversize' | 'outside'
export interface Cell {
  id: number
  kind: CellKind
  /** Fractions of the picture. Only set for plots (the others are not traced). */
  points: Pt[]
  /** Raw pixel contour (kept for plots so overlapping neighbours can be re-traced finer). */
  contour?: [number, number][]
  area: number            // fraction of the picture (the cell's own pixels, digits inside excluded)
  centre: Pt              // fraction of the picture
  bbox: [number, number, number, number]   // fractions
  pixels: number
}
export interface CellOptions {
  /** Pixels darker than this (and grey) are linework. */
  lineLuma?: number
  /** Seal tiny gaps in the lines by growing them this many pixels. */
  grow?: number
  /** Cells smaller than this many pixels are noise (digits' counters, dots). */
  minPixels?: number
  maxCells?: number
  /** The document's own border colour (from the vision pre-pass), for coloured or illustrated layouts. Default: dark grey/black. */
  lineRgb?: [number, number, number]
  /** How close (RGB distance) a pixel must be to `lineRgb` to count as linework. */
  lineTol?: number
  /** Fill colours the pre-pass named as parks, roads or amenities. A cell whose average colour matches one is not a plot. */
  nonPlot?: { rgb: [number, number, number]; kind: string }[]
  /** Erase printed text (plot numbers, sizes, road names): small separate pieces of linework that are not part of the boundary network. Default on. */
  stripText?: boolean
}
export interface CellResult {
  cells: Cell[]
  plots: Cell[]
  width: number
  height: number
  medianArea: number
  counts: { plot: number; park: number; road: number; oversize: number; outside: number; noise: number }
  /** Pieces of linework erased as text before the cells were found. */
  textRemoved?: number
}

const DEFAULTS = { lineLuma: 170, grow: 1, minPixels: 80, maxCells: 4000 }
const NEI4: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]]

/** Linework: dark and nearly grey (a coloured fill, even a dark green, is not a line). */
function lineMask(r: Raster, lumaMax: number, lineRgb?: [number, number, number], tol = 60): Uint8Array {
  const { data, width: W, height: H, channels: C } = r
  const m = new Uint8Array(W * H)
  for (let i = 0, p = 0; i < W * H; i++, p += C) {
    const R = data[p], G = C >= 3 ? data[p + 1] : R, B = C >= 3 ? data[p + 2] : R
    const lo = Math.min(R, G, B), hi = Math.max(R, G, B)
    const luma = 0.299 * R + 0.587 * G + 0.114 * B
    if (lineRgb) { if (Math.hypot(R - lineRgb[0], G - lineRgb[1], B - lineRgb[2]) <= tol) m[i] = 1 } else if (luma < lumaMax && hi - lo < 70) m[i] = 1
  }
  return m
}

function grow(m: Uint8Array, W: number, H: number, n: number): Uint8Array {
  let cur = m
  for (let k = 0; k < n; k++) {
    const h = new Uint8Array(W * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (cur[i] || (x > 0 && cur[i - 1]) || (x < W - 1 && cur[i + 1])) h[i] = 1 }
    const v = new Uint8Array(W * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (h[i] || (y > 0 && h[i - W]) || (y < H - 1 && h[i + W])) v[i] = 1 }
    cur = v
  }
  return cur
}

/** Douglas–Peucker on a closed ring, in pixels. */
export function simplifyRing(ring: [number, number][], eps: number): [number, number][] {
  const n = ring.length
  if (n <= 4) return ring
  let far = 0, best = -1
  for (let i = 1; i < n; i++) { const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]); if (d > best) { best = d; far = i } }
  const dp = (pts: [number, number][]): [number, number][] => {
    if (pts.length <= 2) return pts
    const keep = new Uint8Array(pts.length); keep[0] = 1; keep[pts.length - 1] = 1
    const stack: [number, number][] = [[0, pts.length - 1]]
    while (stack.length) {
      const [a, b] = stack.pop()!
      const [ax, ay] = pts[a], [bx, by] = pts[b], len = Math.hypot(bx - ax, by - ay) || 1e-9
      let bi = -1, bd = eps
      for (let i = a + 1; i < b; i++) { const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len; if (d > bd) { bd = d; bi = i } }
      if (bi >= 0) { keep[bi] = 1; stack.push([a, bi], [bi, b]) }
    }
    return pts.filter((_, i) => keep[i])
  }
  const first = dp(ring.slice(0, far + 1)), second = dp([...ring.slice(far), ring[0]])
  return [...first.slice(0, -1), ...second.slice(0, -1)]
}

/** Outer boundary of one labelled region, as pixel-corner coordinates (a vertex at every turn). The start pixel must be the
 *  region's top-left-most one, so the pixels above and to its left are outside it. Walks clockwise with the region on the right. */
function traceOuter(labels: Int32Array, W: number, H: number, label: number, sx: number, sy: number): [number, number][] {
  const inR = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && labels[y * W + x] === label
  let x = sx, y = sy, d = 0
  const out: [number, number][] = [[sx, sy]]
  let guard = 0
  const limit = 8 * (W + H) + 4 * labels.length
  do {
    const al = d === 0 ? inR(x, y - 1) : d === 1 ? inR(x, y) : d === 2 ? inR(x - 1, y) : inR(x - 1, y - 1)
    const ar = d === 0 ? inR(x, y) : d === 1 ? inR(x - 1, y) : d === 2 ? inR(x - 1, y - 1) : inR(x, y - 1)
    if (al) { out.push([x, y]); d = (d + 3) % 4 } else if (!ar) { out.push([x, y]); d = (d + 1) % 4 }
    if (d === 0) x += 1; else if (d === 1) y += 1; else if (d === 2) x -= 1; else y -= 1
    guard++
  } while ((x !== sx || y !== sy) && guard < limit)
  return out
}

/** Erase printed text from the linework: 8-connected pieces of line that are small in both directions are glyphs (digits, letters, a dimension mark), never a boundary, which is a long connected network. */
export function stripText(m: Uint8Array, W: number, H: number): number {
  const seen = new Uint8Array(W * H)
  const stack = new Int32Array(W * H)
  const maxDim = Math.max(24, 0.022 * Math.max(W, H))
  let removed = 0
  for (let s0 = 0; s0 < W * H; s0++) {
    if (!m[s0] || seen[s0]) continue
    let sp = 0, minX = W, minY = H, maxX = 0, maxY = 0
    stack[sp++] = s0; seen[s0] = 1
    const members: number[] = []
    while (sp) {
      const p = stack[--sp], x = p % W, y = (p - x) / W
      members.push(p)
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
        const q = ny * W + nx
        if (m[q] && !seen[q]) { seen[q] = 1; stack[sp++] = q }
      }
    }
    if (maxX - minX + 1 < maxDim && maxY - minY + 1 < maxDim) { for (const p of members) m[p] = 0; removed++ }
  }
  return removed
}

/** Find the plot cells of a layout picture. */
export function detectCells(r: Raster, opts: CellOptions = {}): CellResult {
  const o = { ...DEFAULTS, ...opts }
  const { width: W, height: H, data, channels: C } = r
  const rawLines = lineMask(r, o.lineLuma, o.lineRgb, o.lineTol ?? 60)
  const textRemoved = opts.stripText === false ? 0 : stripText(rawLines, W, H)
  const lines = grow(rawLines, W, H, o.grow)
  const labels = new Int32Array(W * H) // 0 = line or unlabelled
  const stack = new Int32Array(W * H)
  type Raw = { id: number; pixels: number; minX: number; minY: number; maxX: number; maxY: number; sx: number; sy: number; sumX: number; sumY: number; r: number; g: number; b: number; edge: boolean }
  const raws: Raw[] = []
  let next = 1, noise = 0
  for (let y0 = 0; y0 < H; y0++) for (let x0 = 0; x0 < W; x0++) {
    const s0 = y0 * W + x0
    if (lines[s0] || labels[s0]) continue
    const id = next
    let sp = 0; stack[sp++] = s0; labels[s0] = id
    const c: Raw = { id, pixels: 0, minX: x0, minY: y0, maxX: x0, maxY: y0, sx: x0, sy: y0, sumX: 0, sumY: 0, r: 0, g: 0, b: 0, edge: false }
    while (sp) {
      const p = stack[--sp], x = p % W, y = (p - x) / W
      c.pixels++; c.sumX += x; c.sumY += y
      if (x < c.minX) c.minX = x; if (x > c.maxX) c.maxX = x; if (y < c.minY) c.minY = y; if (y > c.maxY) c.maxY = y
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) c.edge = true
      const q = p * C
      c.r += data[q]; c.g += C >= 3 ? data[q + 1] : data[q]; c.b += C >= 3 ? data[q + 2] : data[q]
      for (const [dx, dy] of NEI4) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
        const n = ny * W + nx
        if (lines[n] || labels[n]) continue
        labels[n] = id; stack[sp++] = n
      }
    }
    if (c.pixels < o.minPixels) { noise++; continue } // keeps its label number unused; fine
    raws.push(c); next++
    if (raws.length > o.maxCells * 3) break
  }
  // The typical plot: the median of cells that do not touch the picture edge and are not green.
  const isGreen = (c: Raw) => { const R = c.r / c.pixels, G = c.g / c.pixels, B = c.b / c.pixels; return G > R + 14 && G > B + 14 && G > 110 }
  const nonPlot = (o.nonPlot ?? []).filter((n) => 0.299 * n.rgb[0] + 0.587 * n.rgb[1] + 0.114 * n.rgb[2] < 235) // a "white" non-plot colour would swallow every plot
  const isNonPlot = (c: Raw) => { const R = c.r / c.pixels, G = c.g / c.pixels, B = c.b / c.pixels; return nonPlot.some((n) => Math.hypot(R - n.rgb[0], G - n.rgb[1], B - n.rgb[2]) < 40) }
  const sized = raws.filter((c) => !c.edge && !isGreen(c) && !isNonPlot(c)).map((c) => c.pixels).sort((a, b) => a - b)
  // Specks (the counters inside big printed digits and letters) are far smaller than any plot: leave them out of "typical".
  const ref = sized.length ? sized[Math.floor(sized.length * 0.85)] : 0
  const body = sized.filter((px) => px >= ref * 0.1)
  // Use the middle half so a few huge blocks or specks do not move the "typical" size.
  const mid = body.length ? body.slice(Math.floor(body.length * 0.25), Math.max(Math.floor(body.length * 0.25) + 1, Math.ceil(body.length * 0.75))) : []
  const medianPx = mid.length ? mid[Math.floor(mid.length / 2)] : 0
  const total = W * H
  const cells: Cell[] = []
  const counts = { plot: 0, park: 0, road: 0, oversize: 0, outside: 0, noise }
  for (const c of raws) {
    let kind: CellKind = 'plot'
    const bw = c.maxX - c.minX + 1, bh = c.maxY - c.minY + 1
    if (c.edge) kind = 'outside'
    else if (isGreen(c) || isNonPlot(c)) kind = 'park'
    else if (medianPx && c.pixels > medianPx * 6) kind = 'oversize'
    else if (medianPx && c.pixels < medianPx * 0.12) kind = 'oversize' // far smaller than a plot: a legend swatch, a dot
    else if (medianPx && Math.min(bw, bh) < Math.sqrt(medianPx) * 0.3) kind = 'road' // a thin strip
    counts[kind]++
    const cell: Cell = {
      id: c.id, kind, points: [], area: c.pixels / total, centre: [round(c.sumX / c.pixels / W), round(c.sumY / c.pixels / H)],
      bbox: [round(c.minX / W), round(c.minY / H), round((c.maxX + 1) / W), round((c.maxY + 1) / H)], pixels: c.pixels,
    }
    if (kind === 'plot') {
      const ring = traceOuter(labels, W, H, c.id, c.sx, c.sy)
      cell.contour = ring
      cell.points = ringToPoints(ring, W, H, Math.max(1.2, 0.0006 * Math.max(W, H)))
    }
    cells.push(cell)
    if (cells.length >= o.maxCells) break
  }
  const plots = cells.filter((c) => c.kind === 'plot' && c.points.length >= 3)
  counts.plot = plots.length
  return { cells, plots, width: W, height: H, medianArea: medianPx / total, counts, textRemoved }
}

const round = (v: number) => Math.round(v * 1e6) / 1e6

/** A pixel contour → simplified corners as fractions, dropping collinear and repeated corners. */
export function ringToPoints(ring: [number, number][], W: number, H: number, eps: number): Pt[] {
  const s = simplifyRing(ring, eps)
  const pts: Pt[] = []
  for (const [x, y] of s) {
    const p: Pt = [round(x / W), round(y / H)]
    const l = pts[pts.length - 1]
    if (!l || l[0] !== p[0] || l[1] !== p[1]) pts.push(p)
  }
  return pts
}

/** The block of plot cells as a crop: their bounding box plus a margin, as fractions. Null when it is (almost) the whole page. */
export function plotBlockBox(plots: Pick<Cell, 'bbox' | 'area'>[], margin = 0.02): { x: number; y: number; w: number; h: number } | null {
  if (!plots.length) return null
  let a = 1, b = 1, c = 0, d = 0
  for (const p of plots) { a = Math.min(a, p.bbox[0]); b = Math.min(b, p.bbox[1]); c = Math.max(c, p.bbox[2]); d = Math.max(d, p.bbox[3]) }
  const x = Math.max(0, a - margin), y = Math.max(0, b - margin), x2 = Math.min(1, c + margin), y2 = Math.min(1, d + margin)
  const box = { x: round(x), y: round(y), w: round(x2 - x), h: round(y2 - y) }
  return box.w * box.h > 0.94 ? null : box
}

/** Re-express cells (fractions of the old picture) as fractions of a crop of it. Cells outside the crop are dropped. */
export function recropCells(cells: Cell[], box: { x: number; y: number; w: number; h: number }): Cell[] {
  const tf = (p: Pt): Pt => [round((p[0] - box.x) / box.w), round((p[1] - box.y) / box.h)]
  const out: Cell[] = []
  for (const c of cells) {
    if (c.centre[0] < box.x || c.centre[0] > box.x + box.w || c.centre[1] < box.y || c.centre[1] > box.y + box.h) continue
    const points = c.points.map(tf)
    out.push({ ...c, points, area: points.length >= 3 ? area(points) : c.area / (box.w * box.h), centre: tf(c.centre), bbox: [...tf([c.bbox[0], c.bbox[1]]), ...tf([c.bbox[2], c.bbox[3]])] as Cell['bbox'] })
  }
  return out
}


