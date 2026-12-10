// lib/plots/vision.ts — Rio Vision Extract: the pure parts. Plot outlines come from the picture's own drawn lines
// (lib/plots/cells.ts), so they cannot drift or overlap. Gemini is only asked to READ the plot numbers on tiles of the
// picture (with overlap) and to point at non-plot areas; this file builds the tile grid, checks the answers, and puts
// each number onto the cell it sits in. Nothing from the AI ever moves a corner. The result is only ever a DRAFT.
// Pure: no network, no database.
import { SHAPE_LIMITS, labelKey, normaliseLabel, overlaps, round6, shapeProblem, type Pt } from '@/lib/plots/geometry'
import { plotNumberOf, simplify, type TraceFlag } from '@/lib/plots/trace/trace'
import type { CellResult } from '@/lib/plots/cells'

/** Where the key and model come from. No model is assumed: it must be named (same variables as Rio's Gemini setup). */
export function visionConfig(env: Record<string, string | undefined> = process.env): { key: string; model: string } | null {
  const key = env.GEMINI_API_KEY?.trim()
  const model = (env.REGROW_MODEL_GEMINI_VISION || env.REGROW_MODEL_GEMINI || '').trim()
  return key && model ? { key, model } : null
}
export const visionConfigured = (env?: Record<string, string | undefined>) => visionConfig(env) !== null

/** Each tile is sent no larger than this on its long edge; plot corners never come from the AI, so nothing can drift. */
export const VISION_TILE_EDGE = 2048
/** Tiles overlap by this fraction so a number cut by one tile's edge is whole in the next. */
export const TILE_OVERLAP = 0.12
export const MAX_TILE_COLS = 3

export const TILE_PROMPT = [
  'You are reading one tile of a real-estate site layout (a plot map).',
  'Task 1: list every PLOT NUMBER printed inside a plot in this tile, exactly as printed (digits and any letter prefix such as N-46).',
  'For each, give the centre of the number\'s text as x,y integers from 0 to 1000 (x from the left edge, y down from the top, relative to this tile).',
  'Ignore any number that is cut off by the tile edge. Never invent or correct numbers; skip any you cannot read clearly. Do not return road widths, dimensions, areas, coordinates or phase names.',
  'Task 2: list the centre x,y of every area in this tile that is NOT a sellable plot: parks, gardens, open space, amenity or utility areas, roundabouts, water bodies, the legend, the title block, north arrow and notes. Say which kind each is.',
].join(' ')

/** Gemini's schema dialect for a tile's answer. */
export const TILE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    labels: { type: 'ARRAY', items: { type: 'OBJECT', properties: { text: { type: 'STRING' }, x: { type: 'NUMBER' }, y: { type: 'NUMBER' } }, required: ['text', 'x', 'y'] } },
    skips: { type: 'ARRAY', items: { type: 'OBJECT', properties: { kind: { type: 'STRING' }, x: { type: 'NUMBER' }, y: { type: 'NUMBER' } }, required: ['kind', 'x', 'y'] } },
  },
  required: ['labels', 'skips'],
} as const

export interface Tile { x: number; y: number; w: number; h: number }
export interface TileLabel { text: string; at: Pt }
export interface TileSkip { kind: string; at: Pt }

/** n×n tiles over the picture (fractions), overlapping, each clamped to the picture. */
export function tileGrid(n: number): Tile[] {
  const size = Math.min(1, 1 / n + TILE_OVERLAP)
  const step = n > 1 ? (1 - size) / (n - 1) : 0
  const out: Tile[] = []
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) out.push({ x: round6(c * step), y: round6(r * step), w: round6(size), h: round6(size) })
  return out
}
/** More plots → smaller tiles (so small numbers are read at full resolution). */
export const tilesFor = (plotCells: number): number => (plotCells > 90 ? 3 : plotCells > 24 ? 2 : 1)

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** A tile answer → points in the whole picture (fractions), or null when it is not the shape asked for. */
export function parseTileAnswer(text: string, tile: Tile): { labels: TileLabel[]; skips: TileSkip[] } | null {
  let json: unknown
  try { json = JSON.parse(text) } catch { return null }
  const o = json as { labels?: unknown; skips?: unknown }
  if (!Array.isArray(o?.labels)) return null
  const at = (x: unknown, y: unknown): Pt | null => {
    const a = num(x), b = num(y)
    if (a === null || b === null || a < 0 || a > 1000 || b < 0 || b > 1000) return null
    return [round6(tile.x + (a / 1000) * tile.w), round6(tile.y + (b / 1000) * tile.h)]
  }
  const labels: TileLabel[] = []
  for (const l of o.labels as { text?: unknown; x?: unknown; y?: unknown }[]) {
    if (typeof l?.text !== 'string') continue
    const p = at(l.x, l.y)
    const text = normaliseLabel(l.text).slice(0, SHAPE_LIMITS.labelMax)
    const n = plotNumberOf(text)
    if (p && n) labels.push({ text: n, at: p })
  }
  const skips: TileSkip[] = []
  if (Array.isArray(o.skips)) for (const k of o.skips as { kind?: unknown; x?: unknown; y?: unknown }[]) {
    const p = at(k?.x, k?.y)
    if (p) skips.push({ kind: typeof k.kind === 'string' ? k.kind.slice(0, 30) : 'other', at: p })
  }
  return { labels, skips }
}

export interface VisionReport {
  cells: number           // closed cells found on the drawing
  plots: number           // plots saved in the draft
  numbered: number
  unnumbered: string[]
  duplicates: string[]
  conflicts: string[]     // cells where tiles read different numbers (the most-agreed one is used)
  unplaced: number        // numbers read but not inside any plot cell
  skippedByAi: number     // cells the AI marked as park / amenity / legend
  dropped: { parks: number; roads: number; oversize: number; invalid: number; overLimit: number }
  overlaps: [string, string][]
  tiles: { n: number; failed: number }
}

const inside = (pt: Pt, poly: Pt[]): boolean => {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

/** Put the numbers the AI read onto the exact cells the picture shows. Corners are never changed. */
export function assignLabels(result: CellResult, reads: { labels: TileLabel[]; skips: TileSkip[] }[], tiles: { n: number; failed: number }): { shapes: VisionShape[]; report: VisionReport } {
  const plots = result.plots
  const report: VisionReport = {
    cells: result.cells.length, plots: 0, numbered: 0, unnumbered: [], duplicates: [], conflicts: [], unplaced: 0, skippedByAi: 0,
    dropped: { parks: result.counts.park, roads: result.counts.road + result.counts.outside, oversize: result.counts.oversize, invalid: 0, overLimit: 0 }, overlaps: [], tiles,
  }
  // Spatial lookup: a coarse grid over the picture.
  const G = 32
  const grid = new Map<number, number[]>()
  plots.forEach((c, i) => {
    const x0 = Math.floor(c.bbox[0] * G), x1 = Math.min(G - 1, Math.floor(c.bbox[2] * G)), y0 = Math.floor(c.bbox[1] * G), y1 = Math.min(G - 1, Math.floor(c.bbox[3] * G))
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) { const k = gy * G + gx; (grid.get(k) ?? grid.set(k, []).get(k)!).push(i) }
  })
  const near = (p: Pt): number[] => grid.get(Math.min(G - 1, Math.floor(p[1] * G)) * G + Math.min(G - 1, Math.floor(p[0] * G))) ?? []
  const cellAt = (p: Pt): number => { for (const i of near(p)) if (inside(p, plots[i].points)) return i; return -1 }
  const reach = Math.sqrt(Math.max(result.medianArea, 1e-9)) * 0.7
  const nearest = (p: Pt): number => {
    let best = -1, bd = reach
    for (let i = 0; i < plots.length; i++) { const d = Math.hypot(plots[i].centre[0] - p[0], plots[i].centre[1] - p[1]); if (d < bd) { bd = d; best = i } }
    return best
  }
  const votes: Map<string, number>[] = plots.map(() => new Map())
  const skipped = new Set<number>()
  for (const t of reads) {
    for (const l of t.labels) {
      let i = cellAt(l.at)
      if (i < 0) i = nearest(l.at)
      if (i < 0) { report.unplaced += 1; continue }
      votes[i].set(l.text, (votes[i].get(l.text) ?? 0) + 1)
    }
    for (const k of t.skips) { const i = cellAt(k.at); if (i >= 0) skipped.add(i) }
  }
  // A cell the AI marked as a non-plot is dropped only when no tile read a plot number inside it.
  const shapes: VisionShape[] = []
  const seen = new Map<string, number>()
  let unnumbered = 0
  const cap = Math.min(VISION_MAX_PLOTS, SHAPE_LIMITS.maxShapes)
  plots.forEach((c, i) => {
    const v = [...votes[i].entries()].sort((a, b) => b[1] - a[1])
    if (!v.length && skipped.has(i)) { report.skippedByAi += 1; return }
    if (shapes.length >= cap) { report.dropped.overLimit += 1; return }
    const points = simplify(c.points)
    const number = v[0]?.[0] ?? null
    if (v.length > 1) report.conflicts.push(`${v.map(([t]) => t).join(' / ')}`)
    const flags: TraceFlag[] = []
    let label: string
    if (!number) { unnumbered += 1; label = `Unnumbered ${unnumbered}`; flags.push('unnumbered') }
    else {
      const k = labelKey(number), n = (seen.get(k) ?? 0) + 1
      seen.set(k, n)
      if (n > 1) { label = `${number} (${n})`; flags.push('duplicate'); if (!report.duplicates.includes(number)) report.duplicates.push(number) }
      else label = number
    }
    if (shapeProblem({ label, kind: 'polygon', points, unitId: null })) { report.dropped.invalid += 1; if (flags.includes('unnumbered')) unnumbered -= 1; return }
    shapes.push({ label, kind: 'polygon', points, flags })
    if (flags.includes('unnumbered')) report.unnumbered.push(label)
  })
  report.plots = shapes.length
  report.numbered = shapes.length - report.unnumbered.length
  if (shapes.length <= 800) {
    for (let i = 0; i < shapes.length && report.overlaps.length < 50; i++) for (let j = i + 1; j < shapes.length && report.overlaps.length < 50; j++) {
      const a = shapes[i], b = shapes[j]
      if (a.points.length && b.points.length && overlaps(a.points, b.points)) report.overlaps.push([a.label, b.label])
    }
  }
  return { shapes, report }
}

export interface VisionShape { label: string; kind: 'polygon'; points: Pt[]; flags: TraceFlag[] }
/** More plots than this in one answer is a sign something is wrong. */
export const VISION_MAX_PLOTS = 600
