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
  /** How linework is told from paper. 'global': one darkness level (clean CAD exports, scans). 'adaptive': darker than the paper
   *  around it (phone photos with shadows, uneven light, paper texture, blue or black pen). 'auto' (default) picks by how even the light is. */
  binarize?: 'global' | 'adaptive' | 'auto'
  /** Morphological closing radius in pixels: seals gaps up to twice this wide where pen strokes do not quite meet, without thickening lines. */
  close?: number
  /** A white margin added around the picture first, so plots whose border is the picture's edge (a tight crop) are still closed cells. */
  pad?: number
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
  /** How the linework was found (for the report). */
  prep?: { binarize: 'global' | 'adaptive'; close: number; pad: number }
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

const lumaAt = (d: Raster['data'], p: number, C: number) => (C >= 3 ? 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2] : d[p])

/** How uneven the paper's light is: the spread (0–255) between the brighter and darker "paper" levels across a coarse grid.
 *  A clean export or flatbed scan is ~0; a phone photo with a shadow is 40+. Each block's paper level is a high percentile of its pixels. */
export function illuminationSpread(r: Raster, grid = 16): number {
  const { data, width: W, height: H, channels: C } = r
  const bw = Math.max(1, Math.floor(W / grid)), bh = Math.max(1, Math.floor(H / grid))
  const levels: number[] = []
  const step = Math.max(1, Math.floor(Math.min(bw, bh) / 12))
  for (let gy = 0; gy + bh <= H; gy += bh) for (let gx = 0; gx + bw <= W; gx += bw) {
    const v: number[] = []
    for (let y = gy; y < gy + bh; y += step) for (let x = gx; x < gx + bw; x += step) v.push(lumaAt(data, (y * W + x) * C, C))
    v.sort((a, b) => a - b)
    levels.push(v[Math.floor(v.length * 0.9)])
  }
  if (levels.length < 4) return 0
  levels.sort((a, b) => a - b)
  return levels[Math.floor(levels.length * 0.9)] - levels[Math.floor(levels.length * 0.1)]
}

/** Adaptive linework (Bradley–Roth): a pixel is ink when it is clearly darker than the mean of the paper around it. Works under
 *  shadows and gradients. Ink of any hue counts when dark; light coloured fills and green areas do not. */
export function adaptiveLineMask(r: Raster, opts: { window?: number; t?: number } = {}): Uint8Array {
  const { data, width: W, height: H, channels: C } = r
  const s = opts.window ?? Math.max(15, Math.round(Math.max(W, H) / 40)), t = opts.t ?? 0.15
  const L = new Float32Array(W * H)
  for (let i = 0, p = 0; i < W * H; i++, p += C) L[i] = lumaAt(data, p, C)
  const I = new Float64Array((W + 1) * (H + 1)) // integral image
  for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += L[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row } }
  const m = new Uint8Array(W * H), h = s >> 1
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - h), y1 = Math.min(H - 1, y + h)
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - h), x1 = Math.min(W - 1, x + h)
      const n = (x1 - x0 + 1) * (y1 - y0 + 1)
      const sum = I[(y1 + 1) * (W + 1) + x1 + 1] - I[y0 * (W + 1) + x1 + 1] - I[(y1 + 1) * (W + 1) + x0] + I[y0 * (W + 1) + x0]
      const i = y * W + x, l = L[i]
      if (l >= (sum / n) * (1 - t) || l > 215) continue
      const p = i * C, R = data[p], G = C >= 3 ? data[p + 1] : R, B = C >= 3 ? data[p + 2] : R
      if (G > R + 14 && G > B + 14) continue // a green fill (park) is never a line
      if (Math.max(R, G, B) - Math.min(R, G, B) < 70 || l < 120) m[i] = 1 // grey ink, or any dark pen (blue, black)
    }
  }
  return m
}

/** Morphological closing (grow then shrink by r): joins strokes that stop short of each other by up to 2r pixels, and keeps line width. */
export function closeLines(m: Uint8Array, W: number, H: number, r: number): Uint8Array {
  if (r <= 0) return m
  const grown = grow(m, W, H, r)
  const inv = new Uint8Array(W * H)
  for (let i = 0; i < W * H; i++) inv[i] = grown[i] ? 0 : 1
  const shrunk = grow(inv, W, H, r)
  const out = new Uint8Array(W * H)
  for (let i = 0; i < W * H; i++) out[i] = shrunk[i] ? 0 : 1
  return out
}

/** Copy of a raster with a white margin of `p` pixels on every side. */
export function padRaster(r: Raster, p: number): Raster {
  if (p <= 0) return r
  const W = r.width + 2 * p, H = r.height + 2 * p, C = r.channels
  const out = new Uint8Array(W * H * C).fill(255)
  for (let y = 0; y < r.height; y++) out.set(r.data.subarray(y * r.width * C, (y + 1) * r.width * C), ((y + p) * W + p) * C)
  return { data: out, width: W, height: H, channels: C }
}

/** The angle (degrees) the drawing's lines are turned by, from -maxDeg to +maxDeg: positive means its horizontals run down to the
 *  right. Rotate the picture by minus this to straighten it. Found by which angle makes the linework project into the sharpest rows and columns. */
export function estimateSkew(r: Raster, opts: { maxDeg?: number; step?: number; sample?: number } = {}): number {
  const maxDeg = opts.maxDeg ?? 8, step = opts.step ?? 0.25, cap = opts.sample ?? 150_000
  const { width: W, height: H } = r
  const mode = illuminationSpread(r) > 40 ? 'adaptive' : 'global'
  const m = mode === 'adaptive' ? adaptiveLineMask(r) : lineMask(r, DEFAULTS.lineLuma)
  const xs: number[] = [], ys: number[] = []
  let count = 0
  for (let i = 0; i < W * H; i++) if (m[i]) count++
  const every = Math.max(1, Math.floor(count / cap))
  for (let i = 0, k = 0; i < W * H; i++) if (m[i] && (k++ % every === 0)) { xs.push(i % W); ys.push(Math.floor(i / W)) }
  if (xs.length < 50) return 0
  const D = Math.ceil(Math.hypot(W, H)) + 2
  const rows = new Float64Array(2 * D), cols = new Float64Array(2 * D)
  let best = 0, bestScore = -1
  for (let a = -maxDeg; a <= maxDeg + 1e-9; a += step) {
    const rad = (a * Math.PI) / 180, c = Math.cos(rad), sn = Math.sin(rad)
    rows.fill(0); cols.fill(0)
    for (let k = 0; k < xs.length; k++) {
      rows[Math.round(ys[k] * c - xs[k] * sn) + D]++
      cols[Math.round(xs[k] * c + ys[k] * sn) + D]++
    }
    let score = 0
    for (let i = 0; i < 2 * D; i++) score += rows[i] * rows[i] + cols[i] * cols[i]
    if (score > bestScore + 1e-6) { bestScore = score; best = a }
  }
  return Math.round(best * 100) / 100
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
  const pad = Math.max(0, Math.round(opts.pad ?? 0))
  if (!pad) return detectCore(r, opts, 0)
  // Detect on a padded copy, then express everything as fractions of the original picture.
  const res = detectCore(padRaster(r, pad), opts, pad)
  const W = r.width, H = r.height, PW = r.width + 2 * pad, PH = r.height + 2 * pad
  const fx = (v: number) => round(Math.min(1, Math.max(0, (v * PW - pad) / W))), fy = (v: number) => round(Math.min(1, Math.max(0, (v * PH - pad) / H)))
  const tf = (c: Cell): Cell => ({
    ...c,
    points: c.points.map((p) => [fx(p[0]), fy(p[1])] as Pt),
    contour: c.contour?.map(([x, y]) => [x - pad, y - pad] as [number, number]),
    centre: [fx(c.centre[0]), fy(c.centre[1])], bbox: [fx(c.bbox[0]), fy(c.bbox[1]), fx(c.bbox[2]), fy(c.bbox[3])],
    area: c.pixels / (W * H),
  })
  const cells = res.cells.map(tf)
  const plots = cells.filter((c) => c.kind === 'plot' && c.points.length >= 3)
  return { ...res, cells, plots, width: W, height: H, medianArea: res.medianArea * (PW * PH) / (W * H) }
}

function detectCore(r: Raster, opts: CellOptions, pad: number): CellResult {
  const o = { ...DEFAULTS, ...opts }
  const { width: W, height: H, data, channels: C } = r
  const mode: 'global' | 'adaptive' = o.lineRgb ? 'global' : o.binarize === 'global' || o.binarize === 'adaptive' ? o.binarize : illuminationSpread(r) > 40 ? 'adaptive' : 'global'
  const rawLines = mode === 'adaptive' ? adaptiveLineMask(r) : lineMask(r, o.lineLuma, o.lineRgb, o.lineTol ?? 60)
  const textRemoved = opts.stripText === false ? 0 : stripText(rawLines, W, H)
  const closeR = Math.max(0, Math.round(o.close ?? (mode === 'adaptive' ? Math.max(2, Math.round(Math.max(W, H) / 900)) : Math.max(1, Math.round(Math.max(W, H) / 1800)))))
  const lines = grow(closeLines(rawLines, W, H, closeR), W, H, o.grow)
  // Rotation-free thickness of every open area: a chamfer distance to the nearest line (3 per step, 4 per diagonal).
  const dt = chamfer(lines, W, H)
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
  const maxDt = new Uint16Array(next + 1)
  for (let i = 0; i < W * H; i++) { const l = labels[i]; if (l && dt[i] > maxDt[l]) maxDt[l] = dt[i] }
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
    else if (medianPx && Math.min(bw, bh) < Math.sqrt(medianPx) * 0.3) kind = 'road' // a thin strip along the axes
    else if (medianPx && isAngledStrip(c.pixels, (2 * maxDt[c.id]) / 3, medianPx)) kind = 'road' // a road corridor at an angle
    counts[kind]++
    const cell: Cell = {
      id: c.id, kind, points: [], area: c.pixels / total, centre: [round(c.sumX / c.pixels / W), round(c.sumY / c.pixels / H)],
      bbox: [round(c.minX / W), round(c.minY / H), round((c.maxX + 1) / W), round((c.maxY + 1) / H)], pixels: c.pixels,
    }
    if (kind === 'plot') {
      const ring = traceOuter(labels, W, H, c.id, c.sx, c.sy)
      cell.contour = ring
      // A curved or hand-drawn edge is a pixel staircase: the tolerance grows with the plot so a big curve becomes a handful of
      // corners, not dozens, while small plots keep the fine tolerance.
      cell.points = ringToPoints(ring, W, H, Math.max(1.2, 0.0006 * Math.max(W, H), 0.015 * Math.sqrt(c.pixels)))
    }
    cells.push(cell)
    if (cells.length >= o.maxCells) break
  }
  const plots = cells.filter((c) => c.kind === 'plot' && c.points.length >= 3)
  counts.plot = plots.length
  return { cells, plots, width: W, height: H, medianArea: medianPx / total, counts, textRemoved, prep: { binarize: mode, close: closeR, pad } }
}

/** A long thin corridor at any angle: its widest point is narrow next to a typical plot, and it is many widths long.
 *  (A plot with a big unremoved symbol in it is narrow in places too, but nowhere near that long.) */
export const isAngledStrip = (pixels: number, width: number, medianPx: number) =>
  width > 0 && width < Math.sqrt(medianPx) * 0.3 && pixels / (width * width) > 10

/** Two-pass chamfer (3-4) distance from every open pixel to the nearest line pixel, capped at 65535. */
function chamfer(lines: Uint8Array, W: number, H: number): Uint16Array {
  const INF = 65535, d = new Uint16Array(W * H)
  for (let i = 0; i < W * H; i++) d[i] = lines[i] ? 0 : INF
  const relax = (i: number, j: number, w: number) => { const v = d[j] + w; if (v < d[i]) d[i] = v > INF ? INF : v }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x
    if (!d[i]) continue
    if (x > 0) relax(i, i - 1, 3)
    if (y > 0) { relax(i, i - W, 3); if (x > 0) relax(i, i - W - 1, 4); if (x < W - 1) relax(i, i - W + 1, 4) }
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x
    if (!d[i]) continue
    if (x < W - 1) relax(i, i + 1, 3)
    if (y < H - 1) { relax(i, i + W, 3); if (x < W - 1) relax(i, i + W + 1, 4); if (x > 0) relax(i, i + W - 1, 4) }
  }
  return d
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


