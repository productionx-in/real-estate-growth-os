// lib/plots/vision.ts — Rio Vision Extract (AI): the pure parts. When the free engine has nothing to trace (a scanned
// PDF page, or a PNG/JPG), staff can ask Gemini to read the picture. The model returns plot outlines and numbers; this
// file turns that answer into drafts the editor can use, and never trusts it: every outline is clamped to the page,
// checked with the same rules as hand-drawn shapes, and anything doubtful is flagged for staff to fix. The result is
// only ever a DRAFT. Pure: no network, no database.
import { SHAPE_LIMITS, area, labelKey, normaliseLabel, overlaps, round6, shapeProblem, type Pt } from '@/lib/plots/geometry'
import { TRACE_LIMITS, plotNumberOf, simplify, type TraceFlag } from '@/lib/plots/trace/trace'

/** Where the key and model come from. No model is assumed: it must be named (same variables as Rio's Gemini setup). */
export function visionConfig(env: Record<string, string | undefined> = process.env): { key: string; model: string } | null {
  const key = env.GEMINI_API_KEY?.trim()
  const model = (env.REGROW_MODEL_GEMINI_VISION || env.REGROW_MODEL_GEMINI || '').trim()
  return key && model ? { key, model } : null
}
export const visionConfigured = (env?: Record<string, string | undefined>) => visionConfig(env) !== null

/** Pictures larger than this many pixels on the long edge are sent smaller; outlines are fractions so nothing shifts. */
export const VISION_LONG_EDGE = 3072
/** More plots than this in one answer is a sign the answer was cut off or invented. */
export const VISION_MAX_PLOTS = 400

export const VISION_PROMPT = [
  'You are reading a real-estate site layout (a plot map) for a CRM. Find every individual sellable PLOT.',
  'For each plot return its plot number exactly as printed, and its outline as the corners of a polygon in order around the plot.',
  'Corners are integers from 0 to 1000: x across the picture from the left edge, y down from the top edge, relative to the whole image.',
  'Do NOT return roads, parks, amenities, the site boundary, legends, title blocks, north arrows or phase blocks that contain other plots.',
  'If a plot has no readable number, return an empty label. Never invent numbers. If you are unsure about a plot, leave it out.',
  'Use as few corners as the shape needs (usually 4).',
].join(' ')

/** Gemini's schema dialect for the answer. */
export const VISION_SCHEMA = {
  type: 'OBJECT',
  properties: {
    plots: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          label: { type: 'STRING' },
          points: { type: 'ARRAY', items: { type: 'OBJECT', properties: { x: { type: 'NUMBER' }, y: { type: 'NUMBER' } }, required: ['x', 'y'] } },
        },
        required: ['label', 'points'],
      },
    },
  },
  required: ['plots'],
} as const

export interface VisionShape { label: string; kind: 'polygon'; points: Pt[]; flags: TraceFlag[] }
export interface VisionReport {
  found: number
  plots: number
  numbered: number
  unnumbered: string[]
  duplicates: string[]
  overlaps: [string, string][]
  dropped: { invalid: number; tooLarge: number; tooSmall: number; overLimit: number }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** The answer's text → plots, or null when it is not the shape asked for (cut off, prose, wrong schema). */
export function parseVisionAnswer(text: string): { label: string; points: { x: number; y: number }[] }[] | null {
  let json: unknown
  try { json = JSON.parse(text) } catch { return null }
  const plots = (json as { plots?: unknown })?.plots
  if (!Array.isArray(plots)) return null
  const out: { label: string; points: { x: number; y: number }[] }[] = []
  for (const p of plots) {
    const o = p as { label?: unknown; points?: unknown }
    if (typeof o?.label !== 'string' || !Array.isArray(o.points)) continue
    const pts = o.points.flatMap((q: unknown) => { const x = num((q as { x?: unknown })?.x), y = num((q as { y?: unknown })?.y); return x === null || y === null ? [] : [{ x, y }] })
    out.push({ label: o.label, points: pts })
  }
  return out
}

/** Model polygons (0–1000) → draft shapes (0–1, y down) plus an honest report. */
export function visionShapes(raw: { label: string; points: { x: number; y: number }[] }[]): { shapes: VisionShape[]; report: VisionReport } {
  const report: VisionReport = { found: raw.length, plots: 0, numbered: 0, unnumbered: [], duplicates: [], overlaps: [], dropped: { invalid: 0, tooLarge: 0, tooSmall: 0, overLimit: 0 } }
  const shapes: VisionShape[] = []
  const seen = new Map<string, number>()
  let unnumbered = 0
  for (const r of raw) {
    if (shapes.length >= Math.min(VISION_MAX_PLOTS, SHAPE_LIMITS.maxShapes)) { report.dropped.overLimit += 1; continue }
    // Corners: scale to 0–1, clamp to the page, drop repeats.
    const pts: Pt[] = []
    for (const q of r.points) {
      const p: Pt = [round6(Math.min(1, Math.max(0, q.x / 1000))), round6(Math.min(1, Math.max(0, q.y / 1000)))]
      const last = pts[pts.length - 1]
      if (!last || last[0] !== p[0] || last[1] !== p[1]) pts.push(p)
    }
    if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop()
    const points = simplify(pts)
    const a = points.length >= 3 ? area(points) : 0
    if (a > TRACE_LIMITS.maxShapeArea) { report.dropped.tooLarge += 1; continue }
    if (a < TRACE_LIMITS.minShapeArea) { report.dropped.tooSmall += 1; continue }
    const typed = normaliseLabel(r.label).slice(0, SHAPE_LIMITS.labelMax)
    const number = plotNumberOf(typed) ?? (typed && typed.length <= 10 ? typed.toUpperCase() : null)
    const flags: TraceFlag[] = []
    let label: string
    if (!number) { unnumbered += 1; label = `Unnumbered ${unnumbered}`; flags.push('unnumbered') }
    else {
      const k = labelKey(number), n = (seen.get(k) ?? 0) + 1
      seen.set(k, n)
      if (n > 1) { label = `${number} (${n})`; flags.push('duplicate'); if (!report.duplicates.includes(number)) report.duplicates.push(number) }
      else label = number
    }
    if (shapeProblem({ label, kind: 'polygon', points, unitId: null })) { report.dropped.invalid += 1; if (flags.includes('unnumbered')) unnumbered -= 1; continue }
    shapes.push({ label, kind: 'polygon', points, flags })
    if (flags.includes('unnumbered')) report.unnumbered.push(label)
  }
  report.plots = shapes.length
  report.numbered = shapes.length - report.unnumbered.length
  if (shapes.length <= 800) {
    for (let i = 0; i < shapes.length && report.overlaps.length < 50; i++) for (let j = i + 1; j < shapes.length && report.overlaps.length < 50; j++) {
      if (overlaps(shapes[i].points, shapes[j].points)) report.overlaps.push([shapes[i].label, shapes[j].label])
    }
  }
  return { shapes, report }
}
