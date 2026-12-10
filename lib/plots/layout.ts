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
