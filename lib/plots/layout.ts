// lib/plots/layout.ts — turning the raw cells of a layout picture into a CLEAN layout, in steps that need no AI:
//   1. cleanLayout: near-rectangular cells become exact rectangles, edges shared between neighbours snap to one line,
//      cells that overlap another are dropped, so the result has no overlaps and no slivers;
//   2. groupBlocks: plots split into blocks (the runs of plots between the roads), so numbers can be read block by block.
// Pure functions on fractions of the picture (0–1, y down), the space the editor uses.
import { area, type Pt } from './geometry'
import type { Cell } from './cells'

export interface CleanReport { input: number; rectified: number; snapped: number; overlapDropped: number; output: number }

const rect = (b: Cell['bbox']): Pt[] => [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]
const inter = (a: Cell['bbox'], b: Cell['bbox']) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
const bboxArea = (b: Cell['bbox']) => (b[2] - b[0]) * (b[3] - b[1])

/** Cluster 1-D coordinates within `tol` and return a function mapping each to its cluster mean. */
function snapper(values: number[], tol: number): (v: number) => number {
  const s = [...values].sort((a, b) => a - b)
  const map = new Map<number, number>()
  let group: number[] = []
  const flush = () => { if (!group.length) return; const m = group.reduce((a, b) => a + b, 0) / group.length; for (const g of group) map.set(g, Math.round(m * 1e6) / 1e6); group = [] }
  for (const v of s) { if (group.length && v - group[group.length - 1] > tol) flush(); group.push(v) }
  flush()
  return (v) => map.get(v) ?? v
}

export function cleanLayout(plots: Cell[], opts: { tol?: number; rectFill?: number; overlapAt?: number } = {}): { plots: Cell[]; report: CleanReport } {
  const tol = opts.tol ?? 0.0025, rectFill = opts.rectFill ?? 0.9, overlapAt = opts.overlapAt ?? 0.3
  const report: CleanReport = { input: plots.length, rectified: 0, snapped: 0, overlapDropped: 0, output: 0 }
  // 1. near-rectangles → exact rectangles (a polygon that fills ≥ 90% of its own box is a rectangle with a few ragged pixels)
  let cells = plots.map((c) => {
    const fill = c.points.length >= 3 ? area(c.points) / Math.max(1e-12, bboxArea(c.bbox)) : 0
    if (fill >= rectFill) { report.rectified++; return { ...c, points: rect(c.bbox) } }
    return c
  })
  // 2. one shared line for edges that are almost the same (rectangles only: irregular plots keep their own corners)
  const rects = cells.filter((c) => c.points.length === 4 && c.points.every((p) => p[0] === c.bbox[0] || p[0] === c.bbox[2]) && c.points.every((p) => p[1] === c.bbox[1] || p[1] === c.bbox[3]))
  const sx = snapper(rects.flatMap((c) => [c.bbox[0], c.bbox[2]]), tol), sy = snapper(rects.flatMap((c) => [c.bbox[1], c.bbox[3]]), tol)
  const ids = new Set(rects.map((c) => c.id))
  cells = cells.map((c) => {
    if (!ids.has(c.id)) return c
    const b: Cell['bbox'] = [sx(c.bbox[0]), sy(c.bbox[1]), sx(c.bbox[2]), sy(c.bbox[3])]
    if (b[2] - b[0] <= 0 || b[3] - b[1] <= 0) return c
    if (b.some((v, i) => v !== c.bbox[i])) report.snapped++
    return { ...c, bbox: b, points: rect(b), area: bboxArea(b), centre: [Math.round(((b[0] + b[2]) / 2) * 1e6) / 1e6, Math.round(((b[1] + b[3]) / 2) * 1e6) / 1e6] as Pt }
  })
  // 3. overlaps: where two cells share more than `overlapAt` of the smaller one, keep the better-shaped (larger) one
  const order = [...cells].sort((a, b) => b.area - a.area)
  const kept: Cell[] = []
  for (const c of order) {
    const clash = kept.some((k) => inter(k.bbox, c.bbox) > overlapAt * Math.min(bboxArea(k.bbox), bboxArea(c.bbox)))
    if (clash) report.overlapDropped++; else kept.push(c)
  }
  const out = cells.filter((c) => kept.includes(c))
  report.output = out.length
  return { plots: out, report }
}

/** Split plots into blocks: plots whose boxes are within about half a plot of each other belong together; a road is wider. Returns a block index per plot (same order). */
export function groupBlocks(plots: Pick<Cell, 'bbox'>[]): { block: number[]; sizes: number[] } {
  const n = plots.length
  if (!n) return { block: [], sizes: [] }
  const dims = plots.map((p) => Math.min(p.bbox[2] - p.bbox[0], p.bbox[3] - p.bbox[1])).sort((a, b) => a - b)
  const gap = dims[Math.floor(dims.length / 2)] * 0.6
  const parent = plots.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const order = plots.map((_, i) => i).sort((a, b) => plots[a].bbox[0] - plots[b].bbox[0])
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    const i = order[a], j = order[b], A = plots[i].bbox, B = plots[j].bbox
    if (B[0] - A[2] > gap) break // sorted by left edge: nothing further right can touch i
    if (B[0] - A[2] <= gap && Math.max(A[0], B[0]) - Math.min(A[2], B[2]) <= gap && Math.max(A[1], B[1]) - Math.min(A[3], B[3]) <= gap) parent[find(i)] = find(j)
  }
  const roots = new Map<number, number>()
  const block = plots.map((_, i) => { const r = find(i); if (!roots.has(r)) roots.set(r, roots.size); return roots.get(r)! })
  const sizes = new Array(roots.size).fill(0)
  for (const b of block) sizes[b]++
  return { block, sizes }
}

export interface BlockTile { x: number; y: number; w: number; h: number }
/** One reading tile per block of plots (so the AI sees a block at a time and its numbers stay inside it). A block of more than `maxPlots` is split in two
 *  along its longer side (with a small overlap); more than `maxTiles` tiles means the page is too fragmented and the caller should use an even grid. */
export function blockTiles(plots: Pick<Cell, 'bbox'>[], block: number[], opts: { margin?: number; maxPlots?: number; maxTiles?: number } = {}): BlockTile[] | null {
  const margin = opts.margin ?? 0.01, maxPlots = opts.maxPlots ?? 60, maxTiles = opts.maxTiles ?? 24
  const n = block.length ? Math.max(...block) + 1 : 0
  if (n < 2) return null
  const tiles: BlockTile[] = []
  for (let b = 0; b < n; b++) {
    const idx = block.map((v, i) => (v === b ? i : -1)).filter((i) => i >= 0)
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0
    for (const i of idx) { const q = plots[i].bbox; x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[2]); y1 = Math.max(y1, q[3]) }
    const box = { x: Math.max(0, x0 - margin), y: Math.max(0, y0 - margin), x2: Math.min(1, x1 + margin), y2: Math.min(1, y1 + margin) }
    const parts = idx.length > maxPlots ? 2 : 1
    const wide = box.x2 - box.x > box.y2 - box.y
    for (let p = 0; p < parts; p++) {
      const ov = 0.06
      if (wide) { const w = (box.x2 - box.x) / parts; tiles.push({ x: Math.max(0, box.x + (parts === 1 ? 0 : p * w - (p ? ov * w : 0))), y: box.y, w: Math.min(1, w * (parts === 1 ? 1 : 1 + ov)), h: box.y2 - box.y }) }
      else { const h = (box.y2 - box.y) / parts; tiles.push({ x: box.x, y: Math.max(0, box.y + (parts === 1 ? 0 : p * h - (p ? ov * h : 0))), w: box.x2 - box.x, h: Math.min(1, h * (parts === 1 ? 1 : 1 + ov)) }) }
    }
  }
  if (tiles.length > maxTiles) return null
  return tiles.map((t) => ({ x: round6(t.x), y: round6(t.y), w: round6(Math.min(t.w, 1 - t.x)), h: round6(Math.min(t.h, 1 - t.y)) }))
}
const round6 = (v: number) => Math.round(v * 1e6) / 1e6
