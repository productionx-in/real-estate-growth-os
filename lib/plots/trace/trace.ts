// lib/plots/trace/trace.ts — Rio's background engine for map set-up (₹0: no AI). From a vector drawing (DXF, vector
// PDF or SVG) it finds the closed outlines that are plots and the plot number written inside each one:
//   1. scale everything to the page (0–1, y down), keeping the aspect ratio;
//   2. keep closed outlines of plot size — not the site boundary or a phase block (too large, or holding two or more
//      other outlines), not symbols and text boxes (too small), not the same outline drawn twice;
//   3. a plot's number is the plot-number-like text inside it nearest its centre (split letters already joined), or
//      the name the file gives the shape;
//   4. outlines with no number, but of plot size, become "Unnumbered n"; two plots with one number become "12" and
//      "12 (2)" — both are flagged for staff to fix in the editor before the preview goes to the client.
// The result is only ever saved as a DRAFT version: nothing is linked, approved or published here. Pure.
import { area, centroid, labelKey, shapeProblem, strictlyInside, overlaps, SHAPE_LIMITS, type Pt } from '@/lib/plots/geometry'
import { DrawingError, type Drawing, type XY } from '@/lib/plots/trace/drawing'

export const TRACE_LIMITS = { maxShapeArea: 0.3, minShapeArea: 2e-6, pad: 0.02, minAspect: 1 / 16 } as const

export type TraceFlag = 'unnumbered' | 'duplicate'
export interface TracedShape { label: string; kind: 'polygon'; points: Pt[]; flags: TraceFlag[] }
export interface TraceReport {
  closedOutlines: number
  plots: number
  numbered: number
  unnumbered: string[]
  duplicates: string[]
  /** Plot-number-like texts that fell outside every plot (a missed outline, or a label placed outside its plot). */
  unusedNumbers: string[]
  overlaps: [string, string][]
  dropped: { tooLarge: number; tooSmall: number; containers: number; sameOutline: number; invalid: number; notPlotSized: number }
}
export interface TraceResult { shapes: TracedShape[]; report: TraceReport; /** Page size in the drawing's units (with margin). */ page: { width: number; height: number }; norm: (p: XY) => Pt }

const PREFIX = /^(?:(?:plot|unit|villa|flat|house)\s*(?:no\.?|number|#)?\s*[-:.#]?\s*)/i
const NUMBER = /^[A-Z]{0,3}[-/ ]?\d{1,4}[A-Z]?$/i

/** "Plot No. 12" → "12", "N-46" → "N-46", "240.5", "30' ROAD", "N" → null. Exported for tests. */
export function plotNumberOf(text: string): string | null {
  const t = text.replace(/\s+/g, ' ').trim().replace(PREFIX, '').trim()
  if (!t || t.length > 10 || !NUMBER.test(t)) return null
  return t.toUpperCase()
}

/** Douglas–Peucker, tightened until the outline has at most `max` corners. */
export function simplify(pts: Pt[], max: number = SHAPE_LIMITS.maxPoints): Pt[] {
  if (pts.length <= max) return pts
  const dp = (eps: number): Pt[] => {
    const keep = new Uint8Array(pts.length); keep[0] = 1; keep[pts.length - 1] = 1
    const stack: [number, number][] = [[0, pts.length - 1]]
    while (stack.length) {
      const [a, b] = stack.pop()!
      let best = -1, dist = eps
      const [ax, ay] = pts[a], [bx, by] = pts[b], len = Math.hypot(bx - ax, by - ay) || 1e-12
      for (let i = a + 1; i < b; i++) {
        const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len
        if (d > dist) { dist = d; best = i }
      }
      if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]) }
    }
    return pts.filter((_, i) => keep[i])
  }
  let eps = 1e-5
  for (let k = 0; k < 30; k++) { const r = dp(eps); if (r.length <= max) return r; eps *= 2 }
  const step = Math.ceil(pts.length / max)
  return pts.filter((_, i) => i % step === 0).slice(0, max)
}

interface Cand { pts: Pt[]; area: number; c: Pt; box: [number, number, number, number]; name?: string; label?: string; drop?: keyof TraceReport['dropped'] }

const boxOf = (p: Pt[]): [number, number, number, number] => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity
  for (const [x, y] of p) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y }
  return [a, b, c, d]
}
const inBox = (p: Pt, b: [number, number, number, number]) => p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3]

export function traceDrawing(d: Drawing): TraceResult {
  // 1. Page: the drawing's extent plus a small margin.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const p of d.paths) for (const [x, y] of p.pts) { if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y }
  const w0 = maxX - minX, h0 = maxY - minY
  if (!(w0 > 0 && h0 > 0)) throw new DrawingError('The drawing has no size: its lines are all on one point or one line.')
  const pad = Math.max(w0, h0) * TRACE_LIMITS.pad
  const W = w0 + 2 * pad, H = h0 + 2 * pad
  if (Math.min(W, H) / Math.max(W, H) < TRACE_LIMITS.minAspect) throw new DrawingError('The drawing is a long thin strip: crop it to the layout and export again.')
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  const norm = (p: XY): Pt => [clamp((p[0] - minX + pad) / W), clamp(d.yUp ? (maxY + pad - p[1]) / H : (p[1] - minY + pad) / H)]

  // 2. Closed outlines of plot size.
  const all: Cand[] = d.paths.filter((p) => p.closed && p.pts.length >= 3).map((p) => {
    const pts = p.pts.map(norm)
    return { pts, area: area(pts), c: centroid(pts), box: boxOf(pts), ...(p.name ? { name: p.name } : {}) }
  })
  const dropped: TraceReport['dropped'] = { tooLarge: 0, tooSmall: 0, containers: 0, sameOutline: 0, invalid: 0, notPlotSized: 0 }
  const seen = new Set<string>()
  const cands: Cand[] = []
  for (const c of all) {
    if (c.area > TRACE_LIMITS.maxShapeArea) { dropped.tooLarge++; continue }
    if (c.area < TRACE_LIMITS.minShapeArea) { dropped.tooSmall++; continue }
    const key = `${c.c[0].toFixed(4)}:${c.c[1].toFixed(4)}:${c.area.toFixed(6)}`
    if (seen.has(key)) { dropped.sameOutline++; continue }
    seen.add(key); cands.push(c)
  }
  // A block or phase outline holds the centres of two or more smaller outlines.
  for (const c of cands) {
    let inside = 0
    for (const o of cands) {
      if (o === c || o.area >= c.area * 0.9 || !inBox(o.c, c.box)) continue
      if (strictlyInside(o.c, c.pts) && ++inside >= 2) break
    }
    if (inside >= 2) c.drop = 'containers'
  }
  let plots = cands.filter((c) => !c.drop)
  dropped.containers = cands.length - plots.length

  // 3. Plot numbers: the file's own name first, else the nearest plot-number text inside the outline.
  const texts = d.texts.map((t) => ({ p: norm([t.x, t.y]), label: plotNumberOf(t.text), used: false })).filter((t) => t.label)
  for (const c of [...plots].sort((a, b) => a.area - b.area)) {
    const own = c.name ? plotNumberOf(c.name) ?? c.name.trim().slice(0, SHAPE_LIMITS.labelMax) : null
    if (own) { c.label = own; continue }
    let best: (typeof texts)[number] | null = null, dist = Infinity
    for (const t of texts) {
      if (t.used || !inBox(t.p, c.box) || !strictlyInside(t.p, c.pts)) continue
      const dd = Math.hypot(t.p[0] - c.c[0], t.p[1] - c.c[1])
      if (dd < dist) { dist = dd; best = t }
    }
    if (best) { best.used = true; c.label = best.label! }
  }

  // 4. Outlines without a number: kept only when they are plot-sized (parks, roads and amenities are not).
  const numbered = plots.filter((c) => c.label)
  if (numbered.length >= 3) {
    const sizes = numbered.map((c) => c.area).sort((a, b) => a - b)
    const median = sizes[Math.floor(sizes.length / 2)]
    plots = plots.filter((c) => {
      if (c.label) return true
      const ok = c.area >= median * 0.25 && c.area <= median * 4
      if (!ok) dropped.notPlotSized++
      return ok
    })
  }

  // Outlines the editor cannot use are left out (and counted), never silently "repaired".
  const shapes: TracedShape[] = []
  const usedLabels = new Map<string, number>()
  const unnumbered: string[] = [], duplicates: string[] = []
  let u = 0
  const ordered = plots.sort((a, b) => (Math.round(a.c[1] * 40) - Math.round(b.c[1] * 40)) || (a.c[0] - b.c[0]))
  for (const c of ordered) {
    const points = simplify(c.pts)
    const flags: TraceFlag[] = []
    let label = c.label
    if (!label) { label = `Unnumbered ${++u}`; flags.push('unnumbered') }
    const k = labelKey(label)
    const n = (usedLabels.get(k) ?? 0) + 1
    usedLabels.set(k, n)
    if (n > 1) { duplicates.push(label); label = `${label} (${n})`.slice(0, SHAPE_LIMITS.labelMax); flags.push('duplicate') }
    if (shapeProblem({ label, kind: 'polygon', points, unitId: null })) { dropped.invalid++; continue }
    if (shapes.length >= SHAPE_LIMITS.maxShapes) break
    shapes.push({ label, kind: 'polygon', points, flags })
    if (flags.includes('unnumbered')) unnumbered.push(label)
  }
  // The first of a duplicated number is flagged too.
  const dupKeys = new Set(duplicates.map(labelKey))
  for (const s of shapes) if (dupKeys.has(labelKey(s.label)) && !s.flags.includes('duplicate')) s.flags.push('duplicate')

  const ov: [string, string][] = []
  for (let i = 0; i < shapes.length && ov.length < 20; i++) for (let j = i + 1; j < shapes.length && ov.length < 20; j++) {
    if (overlaps(shapes[i].points, shapes[j].points)) ov.push([shapes[i].label, shapes[j].label])
  }
  return {
    shapes,
    report: {
      closedOutlines: all.length, plots: shapes.length, numbered: shapes.filter((s) => !s.flags.includes('unnumbered')).length,
      unnumbered, duplicates: [...new Set(duplicates)], unusedNumbers: [...new Set(texts.filter((t) => !t.used).map((t) => t.label!))].slice(0, 200),
      overlaps: ov, dropped,
    },
    page: { width: W, height: H },
    norm,
  }
}
