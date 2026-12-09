// lib/plots/studio.ts — the Console Studio's deterministic tools (pure: no I/O, no AI). Each works the same with Rio
// offline; Rio only ever adds optional label clean-up on top.
//   * parseBlenderJson — 1-click import of a Blender top-view projection:
//       { plots: [{ plot_number, area_sqyd?, polygon_2d_norm: [[x, y], ...] }] }, x / y from 0 to 1, top-left origin.
//   * parseSvgImport   — named SVG polygons / paths (id="N12", data-name="Plot 12"…), normalised by the viewBox.
//   * mergeImport      — put imported outlines onto a draft; a plot keeps its id (and so its confirmed unit link) while
//                        its number is unchanged.
//   * studioQa         — Rio QA Check: overlaps, duplicate numbers, unnumbered, outside the page, too small, crossing.
//   * plotKey / looseKey — plot-number matching: "12", "N12", "P-12", "Plot No. 12", "111/A".
// Staff never see unit numbers: QA reports link counts only.
import { area, labelKey, normaliseLabel, overlaps, round6, selfIntersects, SHAPE_LIMITS, type Pt } from '@/lib/plots/geometry'
import { normaliseKey, parseLayoutSvg, LayoutError } from '@/lib/plots/svg'
import { svgDrawing } from '@/lib/plots/trace/svg-geom'
import { simplify } from '@/lib/plots/trace/trace'
import { DrawingError } from '@/lib/plots/trace/drawing'

export const STUDIO_LIMITS = { jsonBytes: 5_000_000, svgBytes: 3_000_000, plots: SHAPE_LIMITS.maxShapes, slack: 0.002 } as const
export const BACKDROP_LIMITS = { bytes: 15 * 1024 * 1024, aspectTolerance: 0.02, types: ['image/png', 'image/jpeg', 'image/webp'] } as const

export interface ImportedShape { label: string; points: Pt[]; areaSqyd?: number }
export interface ImportResult { shapes: ImportedShape[]; skipped: { label: string; reason: string }[]; total: number }
export class ImportError extends Error {}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** One outline from untrusted numbers: finite, within the page (a hair of slack is clamped), at most 200 corners. */
function cleanOutline(raw: unknown): Pt[] | string {
  if (!Array.isArray(raw)) return 'no outline'
  const pts: Pt[] = []
  for (const p of raw) {
    if (!Array.isArray(p) || p.length < 2) return 'a corner is not [x, y]'
    const x = Number(p[0]), y = Number(p[1])
    if (!Number.isFinite(x) || !Number.isFinite(y)) return 'a corner is not a number'
    if (x < -STUDIO_LIMITS.slack || x > 1 + STUDIO_LIMITS.slack || y < -STUDIO_LIMITS.slack || y > 1 + STUDIO_LIMITS.slack) return 'outside the page (0 to 1)'
    pts.push([round6(clamp01(x)), round6(clamp01(y))])
  }
  // A closing corner equal to the first is dropped; repeated corners too.
  const out = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1])
  if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop()
  if (out.length < SHAPE_LIMITS.minPoints) return 'fewer than 3 corners'
  const simple = simplify(out, SHAPE_LIMITS.maxPoints)
  if (selfIntersects(simple)) return 'the outline crosses itself'
  if (area(simple) < SHAPE_LIMITS.minArea) return 'too small'
  return simple
}

function cleanLabel(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null
  const l = normaliseLabel(String(raw))
  return l && l.length <= SHAPE_LIMITS.labelMax ? l : null
}

function finish(found: ImportedShape[], skipped: ImportResult['skipped'], total: number): ImportResult {
  const seen = new Set<string>()
  const shapes: ImportedShape[] = []
  for (const s of found) {
    if (seen.has(labelKey(s.label))) { skipped.push({ label: s.label, reason: 'number used twice' }); continue }
    seen.add(labelKey(s.label)); shapes.push(s)
  }
  if (!shapes.length) throw new ImportError(skipped.length ? `No plot could be imported (${skipped[0].label}: ${skipped[0].reason}).` : 'The file has no plots.')
  return { shapes, skipped: skipped.slice(0, 200), total }
}

/** Blender projected JSON. Throws ImportError for an unreadable file; plots with problems are skipped and listed. */
export function parseBlenderJson(text: string): ImportResult {
  if (text.length > STUDIO_LIMITS.jsonBytes) throw new ImportError('The JSON file is larger than 5 MB.')
  let data: unknown
  try { data = JSON.parse(text) } catch { throw new ImportError('The file is not valid JSON.') }
  const plots = (data as { plots?: unknown })?.plots
  if (!Array.isArray(plots)) throw new ImportError('Expected { "plots": [ { "plot_number", "polygon_2d_norm" } ] }.')
  if (plots.length > STUDIO_LIMITS.plots) throw new ImportError(`At most ${STUDIO_LIMITS.plots} plots per map.`)
  const found: ImportedShape[] = [], skipped: ImportResult['skipped'] = []
  plots.forEach((p, i) => {
    const o = (p ?? {}) as Record<string, unknown>
    const label = cleanLabel(o.plot_number)
    if (!label) { skipped.push({ label: `#${i + 1}`, reason: 'no plot number' }); return }
    const pts = cleanOutline(o.polygon_2d_norm)
    if (typeof pts === 'string') { skipped.push({ label, reason: pts }); return }
    const a = Number(o.area_sqyd)
    found.push({ label, points: pts, ...(Number.isFinite(a) && a > 0 ? { areaSqyd: Math.round(a * 100) / 100 } : {}) })
  })
  return finish(found, skipped, plots.length)
}

/** Named SVG polygons / paths, placed by the SVG's viewBox (export the SVG at the page image's framing). */
export function parseSvgImport(text: string): ImportResult {
  if (text.length > STUDIO_LIMITS.svgBytes) throw new ImportError('The SVG is larger than 3 MB.')
  let vb: number[], drawing
  try {
    vb = parseLayoutSvg(text).viewBox.split(/\s+/).map(Number)
    drawing = svgDrawing(text)
  } catch (e) {
    throw new ImportError(e instanceof LayoutError || e instanceof DrawingError ? e.message : 'The SVG could not be read.')
  }
  const [x0, y0, w, h] = vb
  if (!(w > 0 && h > 0)) throw new ImportError('The SVG has no usable viewBox.')
  const named = drawing.paths.filter((p) => p.closed && p.name)
  if (named.length > STUDIO_LIMITS.plots) throw new ImportError(`At most ${STUDIO_LIMITS.plots} plots per map.`)
  const found: ImportedShape[] = [], skipped: ImportResult['skipped'] = []
  for (const p of named) {
    const label = cleanLabel(p.name)
    if (!label) { skipped.push({ label: String(p.name).slice(0, 20), reason: 'plot number too long' }); continue }
    const pts = cleanOutline(p.pts.map(([x, y]) => [(x - x0) / w, (y - y0) / h]))
    if (typeof pts === 'string') { skipped.push({ label, reason: pts }); continue }
    found.push({ label, points: pts })
  }
  if (!named.length) throw new ImportError('No named plots found. Name each plot shape with its number (id="N12" or data-name="Plot 12").')
  return finish(found, skipped, named.length)
}

export interface DraftShape { id?: string; label: string; kind: 'polygon' | 'rect'; points: Pt[] }

/** 'replace': the draft becomes exactly the import. 'merge': imported numbers replace those outlines, the rest stay.
 *  Either way a plot whose number already exists keeps its id, so a confirmed unit link survives. */
export function mergeImport(existing: DraftShape[], imported: ImportedShape[], mode: 'replace' | 'merge'): { shapes: DraftShape[]; added: number; updated: number; removed: number } {
  const byKey = new Map(existing.map((s) => [labelKey(s.label), s]))
  const importedKeys = new Set(imported.map((s) => labelKey(s.label)))
  let added = 0, updated = 0
  const fromImport: DraftShape[] = imported.map((s) => {
    const old = byKey.get(labelKey(s.label))
    if (old) updated++; else added++
    return { ...(old?.id ? { id: old.id } : {}), label: old?.label ?? s.label, kind: 'polygon', points: s.points }
  })
  const kept = mode === 'merge' ? existing.filter((s) => !importedKeys.has(labelKey(s.label))) : []
  return { shapes: [...kept, ...fromImport], added, updated, removed: mode === 'replace' ? existing.filter((s) => !importedKeys.has(labelKey(s.label))).length : 0 }
}

export interface StudioQa {
  total: number
  overlaps: [string, string][]
  duplicates: string[]
  unnumbered: string[]
  outOfBounds: string[]
  tooSmall: string[]
  crossing: string[]
  /** Counts only — staff never see which unit is which. */
  links?: { linked: number; matchable: number; unmatched: number }
  ok: boolean
}

const UNNUMBERED = /^(unnumbered\b|\?|plot$)|^[^0-9]*$/i

/** Rio QA Check (deterministic). */
export function studioQa(shapes: { label: string; points: Pt[] }[], links?: StudioQa['links']): StudioQa {
  const seen = new Map<string, number>()
  for (const s of shapes) seen.set(labelKey(s.label), (seen.get(labelKey(s.label)) ?? 0) + 1)
  const duplicates = [...new Set(shapes.filter((s) => (seen.get(labelKey(s.label)) ?? 0) > 1).map((s) => normaliseLabel(s.label)))]
  const outOfBounds = shapes.filter((s) => s.points.some(([x, y]) => !(x >= 0 && x <= 1 && y >= 0 && y <= 1))).map((s) => s.label)
  const crossing = shapes.filter((s) => s.points.length >= 3 && selfIntersects(s.points)).map((s) => s.label)
  const tooSmall = shapes.filter((s) => s.points.length < 3 || area(s.points) < SHAPE_LIMITS.minArea * 10).map((s) => s.label)
  const unnumbered = shapes.filter((s) => UNNUMBERED.test(normaliseLabel(s.label))).map((s) => s.label)
  const ov: [string, string][] = []
  const valid = shapes.filter((s) => s.points.length >= 3 && !crossing.includes(s.label))
  // Bounding boxes first: overlaps() is only run on plots whose boxes touch.
  const box = valid.map((s) => { let a = 1, b = 1, c = 0, d = 0; for (const [x, y] of s.points) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y) } return [a, b, c, d] })
  for (let i = 0; i < valid.length && ov.length < 200; i++) for (let j = i + 1; j < valid.length && ov.length < 200; j++) {
    const [a, b] = [box[i], box[j]]
    if (a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]) continue
    if (overlaps(valid[i].points, valid[j].points)) ov.push([normaliseLabel(valid[i].label), normaliseLabel(valid[j].label)])
  }
  const cap = (l: string[]) => l.slice(0, 100)
  return {
    total: shapes.length, overlaps: ov, duplicates: cap(duplicates), unnumbered: cap(unnumbered), outOfBounds: cap(outOfBounds), tooSmall: cap(tooSmall), crossing: cap(crossing),
    ...(links ? { links } : {}),
    ok: !ov.length && !duplicates.length && !outOfBounds.length && !crossing.length && !tooSmall.length,
  }
}

/** A plot number for exact matching ("N-46" → "N46", "111/A" → "111A"). */
export const plotKey = (raw: string) => normaliseKey(raw)
export { looseKey } from '@/lib/plots/match'

/** Is the page image's shape close enough to hold this backdrop 1:1? */
export function backdropFits(page: { width: number; height: number }, img: { width: number; height: number }): boolean {
  const a = page.width / page.height, b = img.width / img.height
  return Math.abs(a - b) / a <= BACKDROP_LIMITS.aspectTolerance
}
