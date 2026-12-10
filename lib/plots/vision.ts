// lib/plots/vision.ts — Rio Vision Extract: the pure parts. Plot outlines come from the picture's own drawn lines
// (lib/plots/cells.ts), so they cannot drift or overlap. Gemini is only asked to READ the plot numbers on tiles of the
// picture (with overlap) and to point at non-plot areas; this file builds the tile grid, checks the answers, and puts
// each number onto the cell it sits in. Nothing from the AI ever moves a corner. The result is only ever a DRAFT.
// Pure: no network, no database.
import { SHAPE_LIMITS, labelKey, normaliseLabel, overlaps, round6, shapeProblem, type Pt } from '@/lib/plots/geometry'
import { plotNumberOf, simplify, type TraceFlag } from '@/lib/plots/trace/trace'
import type { CellResult } from '@/lib/plots/cells'
import { attrsFromText, nearestRoad, parseRoadWidth, type ShapeAttrs } from '@/lib/plots/measure'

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

/** What the pre-pass learned about this document: how its plots are drawn and numbered. All optional: a failed pre-pass just means defaults. */
export interface DocStyle {
  borderRgb: [number, number, number] | null     // the plot border colour, only when it is NOT plain dark grey/black
  nonPlot: { kind: string; rgb: [number, number, number] }[]
  numbering: 'numeric' | 'alphanumeric' | 'block-wise' | 'mixed' | null
  examples: string[]
  notes: string
}

export const PRE_PROMPT = [
  'You are looking at a cropped real-estate site layout (a plot map). Describe how THIS document is drawn so a program can read it. Do not list every plot.',
  'border_color: the colour of the lines that outline individual plots, as #RRGGBB (black #000000 for a normal black-and-white print).',
  'non_plot: the fill colours used for areas that are NOT sellable plots (parks, gardens, open space, amenities, roads, water, roundabouts), each with a kind and #RRGGBB. Leave out white and leave out the plot fill itself.',
  'numbering: how plots are numbered: numeric (1, 2, 3), alphanumeric (A-12, N-46, 12A), block-wise (a block letter or name plus a number) or mixed.',
  'examples: up to 8 plot numbers exactly as printed (not road widths, dimensions or areas).',
  'notes: one short sentence on anything unusual (illustrated brochure, coloured plots, numbers outside plots).',
].join(' ')
export const PRE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    border_color: { type: 'STRING' },
    non_plot: { type: 'ARRAY', items: { type: 'OBJECT', properties: { kind: { type: 'STRING' }, color: { type: 'STRING' } }, required: ['kind', 'color'] } },
    numbering: { type: 'STRING' },
    examples: { type: 'ARRAY', items: { type: 'STRING' } },
    notes: { type: 'STRING' },
  },
  required: ['border_color', 'non_plot', 'numbering', 'examples'],
} as const

const hexRgb = (h: unknown): [number, number, number] | null => {
  if (typeof h !== 'string') return null
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim())
  if (!m) return null
  const v = parseInt(m[1], 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}
const luma = (c: [number, number, number]) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]

export function parsePreAnswer(text: string): DocStyle | null {
  let json: unknown
  try { json = JSON.parse(text) } catch { return null }
  const o = json as { border_color?: unknown; non_plot?: unknown; numbering?: unknown; examples?: unknown; notes?: unknown }
  if (!o || typeof o !== 'object') return null
  const border = hexRgb(o.border_color)
  // Plain black/grey linework is the default; only a coloured or light border needs its own colour.
  const chroma = border ? Math.max(...border) - Math.min(...border) : 0
  const borderRgb = border && (chroma > 50 || luma(border) > 110) ? border : null
  const nonPlot: DocStyle['nonPlot'] = []
  if (Array.isArray(o.non_plot)) for (const n of (o.non_plot as { kind?: unknown; color?: unknown }[]).slice(0, 8)) {
    const rgb = hexRgb(n?.color)
    const kind = typeof n?.kind === 'string' ? n.kind.slice(0, 30) : 'other'
    if (rgb && luma(rgb) < 235 && !/plot/i.test(kind)) nonPlot.push({ kind, rgb })
  }
  const numbering = o.numbering === 'numeric' || o.numbering === 'alphanumeric' || o.numbering === 'block-wise' || o.numbering === 'mixed' ? o.numbering : null
  const examples = Array.isArray(o.examples) ? (o.examples as unknown[]).map((e) => (typeof e === 'string' ? plotNumberOf(normaliseLabel(e)) : null)).filter((e): e is string => !!e).slice(0, 8) : []
  return { borderRgb, nonPlot, numbering, examples, notes: typeof o.notes === 'string' ? o.notes.slice(0, 200) : '' }
}

/** The tile prompt, with what the pre-pass learned about how this document numbers its plots. */
export function tilePrompt(style: DocStyle | null): string {
  return [
    'You are reading one tile of a real-estate site layout (a plot map).',
    'Task 1: list every PLOT NUMBER printed inside a plot in this tile, exactly as printed (digits and any letter prefix such as N-46).',
    style?.examples.length ? `This layout numbers its plots like: ${style.examples.join(', ')}.` : '',
    'For each, give box_2d, the tight box around the number\'s text, as [ymin, xmin, ymax, xmax] integers from 0 to 1000 relative to THIS tile (y down from the top, x from the left).',
    'Ignore any number cut off by the tile edge. Never invent or correct numbers; skip any you cannot read clearly. A road width, dimension or area is never a plot number.',
    'For each plot number, also copy what is printed inside or right beside THAT plot, exactly as printed, or leave it empty: dims (its dimensions, e.g. 30\'x40\' or 9.14m x 12.19m), area (e.g. 133.33 Sq.Yds, 1200 Sft, 5 Guntas) and facing (e.g. East, NE). Never compute or guess them.',
    'Task 2: list the box_2d of every area in this tile that is NOT a sellable plot: parks, gardens, open space, amenity or utility areas, roundabouts, water bodies, the legend, the title block, north arrow and notes. Say which kind each is.',
    'Task 3: list every road width printed on a road in this tile (e.g. 40\' WIDE ROAD, 30 FT RD, 12 M ROAD) as text, exactly as printed, with its box_2d.',
  ].filter(Boolean).join(' ')
}
/** Kept for callers that want the plain prompt. */
export const TILE_PROMPT = tilePrompt(null)

const BOX = { type: 'ARRAY', items: { type: 'INTEGER' } } as const
/** Gemini's schema dialect for a tile's answer. box_2d is Gemini's own [ymin, xmin, ymax, xmax] convention. */
export const TILE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    labels: { type: 'ARRAY', items: { type: 'OBJECT', properties: { text: { type: 'STRING' }, box_2d: BOX, dims: { type: 'STRING' }, area: { type: 'STRING' }, facing: { type: 'STRING' } }, required: ['text', 'box_2d'] } },
    skips: { type: 'ARRAY', items: { type: 'OBJECT', properties: { kind: { type: 'STRING' }, box_2d: BOX }, required: ['kind', 'box_2d'] } },
    roads: { type: 'ARRAY', items: { type: 'OBJECT', properties: { text: { type: 'STRING' }, box_2d: BOX }, required: ['text', 'box_2d'] } },
  },
  required: ['labels', 'skips'],
} as const

export interface Tile { x: number; y: number; w: number; h: number }
export interface TileLabel { text: string; at: Pt; /** Dimensions, area, facing printed with the plot (parsed). */ attrs?: ShapeAttrs }
export interface TileRoad { widthFt: number; at: Pt }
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

/** What one tile said, still in the tile's own 0–1 space (u across, v down) so the reading order can be checked before it is mapped. */
export interface RawRead { tile: Tile; labels: { text: string; at: Pt; attrs?: ShapeAttrs }[]; skips: { kind: string; at: Pt }[]; roads?: TileRoad[] }

/** A box_2d [ymin, xmin, ymax, xmax] (0–1000) or an older {x, y} point → the centre as 0–1 of the tile, or null. */
function centreOf(o: { box_2d?: unknown; x?: unknown; y?: unknown } | null | undefined): Pt | null {
  if (!o) return null
  const b = o.box_2d
  if (Array.isArray(b) && b.length === 4 && b.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    const [y0, x0, y1, x1] = b as number[]
    if (Math.min(y0, x0, y1, x1) < 0 || Math.max(y0, x0, y1, x1) > 1000) return null
    return [(x0 + x1) / 2000, (y0 + y1) / 2000]
  }
  const a = num(o.x), c = num(o.y)
  return a !== null && c !== null && a >= 0 && a <= 1000 && c >= 0 && c <= 1000 ? [a / 1000, c / 1000] : null
}

/** A tile answer → numbers and non-plot spots in the tile's own space, or null when it is not the shape asked for. */
export function parseTileAnswer(text: string, tile: Tile): RawRead | null {
  let json: unknown
  try { json = JSON.parse(text) } catch { return null }
  const o = json as { labels?: unknown; skips?: unknown }
  if (!Array.isArray(o?.labels)) return null
  const labels: RawRead['labels'] = []
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.slice(0, 60) : null)
  for (const l of o.labels as { text?: unknown; box_2d?: unknown; x?: unknown; y?: unknown; dims?: unknown; area?: unknown; facing?: unknown }[]) {
    if (typeof l?.text !== 'string') continue
    const p = centreOf(l)
    const n = plotNumberOf(normaliseLabel(l.text).slice(0, SHAPE_LIMITS.labelMax))
    if (!p || !n) continue
    const attrs = attrsFromText({ dims: str(l.dims), area: str(l.area), facing: str(l.facing) })
    labels.push(Object.keys(attrs).length ? { text: n, at: p, attrs } : { text: n, at: p })
  }
  const skips: RawRead['skips'] = []
  if (Array.isArray(o.skips)) for (const k of o.skips as { kind?: unknown; box_2d?: unknown; x?: unknown; y?: unknown }[]) {
    const p = centreOf(k)
    if (p) skips.push({ kind: typeof k.kind === 'string' ? k.kind.slice(0, 30) : 'other', at: p })
  }
  const roads: TileRoad[] = []
  const ro = (json as { roads?: unknown }).roads
  if (Array.isArray(ro)) for (const k of ro as { text?: unknown; box_2d?: unknown }[]) {
    const p = centreOf(k), w = typeof k?.text === 'string' ? parseRoadWidth(k.text.slice(0, 60)) : null
    if (p && w) roads.push({ widthFt: w, at: p })
  }
  return { tile, labels, skips, roads }
}

/** Tile space → the whole picture (0–1 of the cropped parcel). `swap` reads the pair as (v, u) instead. */
export function mapRead(r: RawRead, swap = false): { labels: TileLabel[]; skips: TileSkip[]; roads: TileRoad[] } {
  const at = (p: Pt): Pt => {
    const [u, v] = swap ? [p[1], p[0]] : p
    return [round6(r.tile.x + u * r.tile.w), round6(r.tile.y + v * r.tile.h)]
  }
  return {
    labels: r.labels.map((l) => (l.attrs ? { text: l.text, at: at(l.at), attrs: l.attrs } : { text: l.text, at: at(l.at) })),
    skips: r.skips.map((k) => ({ kind: k.kind, at: at(k.at) })),
    roads: (r.roads ?? []).map((k) => ({ widthFt: k.widthFt, at: at(k.at) })),
  }
}

const inside = (pt: Pt, poly: Pt[]): boolean => {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

/** A coarse grid over the plot cells: which cell holds a point, or the nearest centre within reach. */
export function locator(result: CellResult) {
  const plots = result.plots
  const G = 32
  const grid = new Map<number, number[]>()
  plots.forEach((c, i) => {
    const x0 = Math.floor(c.bbox[0] * G), x1 = Math.min(G - 1, Math.floor(c.bbox[2] * G)), y0 = Math.floor(c.bbox[1] * G), y1 = Math.min(G - 1, Math.floor(c.bbox[3] * G))
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) { const k = gy * G + gx; (grid.get(k) ?? grid.set(k, []).get(k)!).push(i) }
  })
  const near = (p: Pt): number[] => grid.get(Math.min(G - 1, Math.max(0, Math.floor(p[1] * G))) * G + Math.min(G - 1, Math.max(0, Math.floor(p[0] * G)))) ?? []
  const cellAt = (p: Pt): number => { for (const i of near(p)) if (inside(p, plots[i].points)) return i; return -1 }
  const reach = Math.sqrt(Math.max(result.medianArea, 1e-9)) * 0.7
  const nearest = (p: Pt): number => {
    let best = -1, bd = reach
    for (let i = 0; i < plots.length; i++) { const d = Math.hypot(plots[i].centre[0] - p[0], plots[i].centre[1] - p[1]); if (d < bd) { bd = d; best = i } }
    return best
  }
  return { cellAt, nearest }
}

/** Models differ in whether a pair is (x, y) or (y, x). Both readings are tried against the real cells; the one that lands
 *  more numbers INSIDE a cell wins. `rate` is the share of numbers that landed inside a cell with the winning reading. */
export function chooseOrder(result: CellResult, raw: RawRead[]): { swap: boolean; rate: number; read: number } {
  const loc = locator(result)
  const score = (swap: boolean) => { let hit = 0, all = 0; for (const r of raw) for (const l of mapRead(r, swap).labels) { all++; if (loc.cellAt(l.at) >= 0) hit++ } return { hit, all } }
  const a = score(false), b = score(true)
  const win = b.hit > a.hit ? { swap: true, ...b } : { swap: false, ...a }
  return { swap: win.swap, rate: win.all ? win.hit / win.all : 0, read: win.all }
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
  read: number            // numbers the AI read (a number seen in two overlapping tiles counts twice)
  placed: number          // of those, how many landed in (or right beside) a plot cell
}

/** Put the numbers the AI read onto the exact cells the picture shows. Corners are never changed. */
export function assignLabels(result: CellResult, reads: { labels: TileLabel[]; skips: TileSkip[]; roads?: TileRoad[] }[], tiles: { n: number; failed: number }): { shapes: VisionShape[]; report: VisionReport; roads: TileRoad[] } {
  const plots = result.plots
  const report: VisionReport = {
    cells: result.cells.length, plots: 0, numbered: 0, unnumbered: [], duplicates: [], conflicts: [], unplaced: 0, skippedByAi: 0,
    dropped: { parks: result.counts.park, roads: result.counts.road + result.counts.outside, oversize: result.counts.oversize, invalid: 0, overLimit: 0 }, overlaps: [], tiles, read: 0, placed: 0,
  }
  const { cellAt, nearest } = locator(result)
  const votes: Map<string, number>[] = plots.map(() => new Map())
  // What was printed with each number in each cell (dimensions, area, facing): kept per number so the winning one's are used.
  const printed: Map<string, ShapeAttrs>[] = plots.map(() => new Map())
  const roads: TileRoad[] = []
  const skipped = new Set<number>()
  for (const t of reads) {
    for (const l of t.labels) {
      let i = cellAt(l.at)
      if (i < 0) i = nearest(l.at)
      report.read += 1
      if (i < 0) { report.unplaced += 1; continue }
      report.placed += 1
      votes[i].set(l.text, (votes[i].get(l.text) ?? 0) + 1)
      if (l.attrs) printed[i].set(l.text, { ...l.attrs, ...(printed[i].get(l.text) ?? {}) })
    }
    for (const rd of t.roads ?? []) if (!roads.some((x) => Math.hypot(x.at[0] - rd.at[0], x.at[1] - rd.at[1]) < 0.01 && x.widthFt === rd.widthFt)) roads.push(rd)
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
    const attrs: ShapeAttrs = { ...(number ? printed[i].get(number) ?? {} : {}) }
    if (attrs.roadFt === undefined) { const w = nearestRoad(c.centre, roads, Math.sqrt(Math.max(result.medianArea, 1e-9)) * 1.6); if (w) attrs.roadFt = w }
    shapes.push({ label, kind: 'polygon', points, flags, ...(Object.keys(attrs).length ? { attrs } : {}) })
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
  return { shapes, report, roads }
}

export interface VisionShape { label: string; kind: 'polygon'; points: Pt[]; flags: TraceFlag[]; attrs?: ShapeAttrs }
/** More plots than this in one answer is a sign something is wrong. */
export const VISION_MAX_PLOTS = 600
