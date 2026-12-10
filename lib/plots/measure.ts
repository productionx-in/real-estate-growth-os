// lib/plots/measure.ts — what a layout says about each plot's size (pure: no network, no database).
// Written values (dimensions "30'x40'", areas "133.33 Sq.Yds" / "1200 sft" / "5 Guntas", facing, road widths) are parsed
// into canonical units: lengths in feet, areas in square feet. A map scale (feet per picture pixel) comes from one edge of
// known length that staff set, or from the written dimensions themselves; with it every outline's area can be measured and
// checked against the written value and the imported inventory sheet. Coordinates stay fractions 0–1 of the stored page.
import { round6, type Pt } from './geometry'
import { looseKey } from './match'

// ---- Units -------------------------------------------------------------------------------------------------------------
export const SQFT_PER = { sqft: 1, sqyd: 9, sqm: 10.763910417, gunta: 1089, cent: 435.6, acre: 43560 } as const
export type AreaUnit = keyof typeof SQFT_PER
export const FT_PER = { ft: 1, m: 3.280839895, yd: 3 } as const
export type LengthUnit = keyof typeof FT_PER

const NUM = String.raw`(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)`
const toNum = (s: string) => Number(s.replace(/,/g, ''))
const r2 = (n: number) => Math.round(n * 100) / 100

/** An area unit word as printed on Indian layouts, or null. */
export function areaUnitOf(raw: string): AreaUnit | null {
  const s = raw.toLowerCase().replace(/[\s.]/g, '')
  if (/^(sq(uare)?)?y(ar)?ds?$|^s(q)?yds?$|^sqy$|^gajs?$/.test(s)) return 'sqyd'
  if (/^(sq(uare)?)?f(ee|oo)?t$|^s(q)?ft$|^sft$|^ft2$|^ft²$/.test(s)) return 'sqft'
  if (/^(sq(uare)?)?m(e?t(e?r)?s?|tr?s?)?$|^sqm$|^m2$|^m²$/.test(s) && s !== 'm') return 'sqm'
  if (/^gu?n?th?as?$|^gts?$|^guntha?s?$/.test(s)) return 'gunta'
  if (/^cents?$/.test(s)) return 'cent'
  if (/^acs?$|^acres?$/.test(s)) return 'acre'
  if (s === 'sqyard' || s === 'squareyard' || s === 'squareyards') return 'sqyd'
  return null
}

/** "133.33 Sq.Yds", "1,200 sft", "5 Guntas", "111.48 Sq.M" → the value in square feet (and how it was written). */
export function parseArea(text: string, fallback: AreaUnit | null = null): { sqft: number; value: number; unit: AreaUnit } | null {
  const m = new RegExp(`${NUM}\\s*((?:sq(?:uare)?\\.?\\s*)?(?:y(?:ar)?ds?|f(?:ee|oo)?t|m(?:e?t(?:e?r)?s?|trs?)?)\\b\\.?|s\\.?\\s*y\\.?\\s*d\\.?s?|s\\.?\\s*f\\.?\\s*t\\.?|syds?|sft|sqm|m2|m²|ft2|ft²|gu?nth?as?|guntha?s?|gts?|cents?|acres?|gajs?)`, 'i').exec(text)
  if (m) {
    const unit = areaUnitOf(m[2])
    const value = toNum(m[1])
    if (unit && value > 0 && Number.isFinite(value)) return { sqft: value * SQFT_PER[unit], value, unit }
  }
  if (fallback) {
    const n = new RegExp(`^\\s*${NUM}\\s*$`).exec(text)
    if (n && toNum(n[1]) > 0) return { sqft: toNum(n[1]) * SQFT_PER[fallback], value: toNum(n[1]), unit: fallback }
  }
  return null
}

/** One written length in feet: 30', 30 ft, 30'-6", 30' 6", 9.14 m, 9.14mtrs, or a bare number in `bare` units. */
export function parseLength(text: string, bare: LengthUnit = 'ft'): number | null {
  const s = text.trim().replace(/[’′]/g, "'").replace(/[”″]/g, '"')
  let m = /^(\d+(?:\.\d+)?)\s*'\s*-?\s*(\d+(?:\.\d+)?)\s*"?$/.exec(s)
  if (m) return Number(m[1]) + Number(m[2]) / 12
  m = /^(\d+(?:\.\d+)?)\s*('|ft\.?|feet|foot)$/i.exec(s)
  if (m) return Number(m[1])
  m = /^(\d+(?:\.\d+)?)\s*(m|mt|mtr|mtrs|meters?|metres?)\.?$/i.exec(s)
  if (m) return Number(m[1]) * FT_PER.m
  m = /^(\d+(?:\.\d+)?)\s*(yd|yds|yards?)\.?$/i.exec(s)
  if (m) return Number(m[1]) * FT_PER.yd
  m = /^(\d+(?:\.\d+)?)\s*"$/.exec(s)
  if (m) return Number(m[1]) / 12
  m = /^(\d+(?:\.\d+)?)$/.exec(s)
  return m ? Number(m[1]) * FT_PER[bare] : null
}

/** "30'x40'", "30 X 40", "60' × 100'", "30'-6\" x 40'", "9.14m x 12.19m", "30x40x32x41" → side lengths in feet. A unit
 *  written on one side applies to the bare ones ("30 x 40 ft"). Two sides = width × depth; four = sides in order. */
export function parseDimensions(text: string): { sidesFt: number[]; areaSqft: number } | null {
  const s = text.replace(/[’′]/g, "'").replace(/[”″]/g, '"').replace(/\s+/g, ' ').trim()
  const parts = s.split(/\s*[x×X*]\s*/).map((p) => p.trim()).filter(Boolean)
  if (parts.length !== 2 && parts.length !== 4) return null
  const unitOf = (p: string): LengthUnit | null => (/m(t|tr|trs|eters?|etres?)?\.?$/i.test(p) && !/ft|'/.test(p) ? 'm' : /'|ft|feet/i.test(p) ? 'ft' : null)
  const bare = parts.map(unitOf).find((u) => u) ?? 'ft'
  // a trailing unit after the last number ("30 x 40 ft") belongs to every side
  const sides = parts.map((p) => parseLength(p.replace(/\s*(ft|feet|m|mtrs?)\.?$/i, (u) => (/^\s*m/i.test(u) ? ' m' : "'")), bare))
  if (sides.some((v) => v === null || !(v > 0) || v > 5000)) return null
  const f = sides as number[]
  const areaSqft = f.length === 2 ? f[0] * f[1] : ((f[0] + f[2]) / 2) * ((f[1] + f[3]) / 2)
  return { sidesFt: f.map(r2), areaSqft: r2(areaSqft) }
}

export const FACINGS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const
export type Facing = (typeof FACINGS)[number]
export const FACING_NAME: Record<Facing, string> = { N: 'North', NE: 'North-East', E: 'East', SE: 'South-East', S: 'South', SW: 'South-West', W: 'West', NW: 'North-West' }

/** "East", "E", "E-facing", "North East", "N.E.", "NE Facing" → 'E' / 'NE'. */
export function parseFacing(text: string | null | undefined): Facing | null {
  if (!text) return null
  const s = text.toUpperCase().replace(/FACING|FACE|PLOT|ROAD/g, ' ').replace(/[^A-Z]+/g, ' ').trim()
  const word = s.replace(/NORTH/g, 'N').replace(/SOUTH/g, 'S').replace(/EAST/g, 'E').replace(/WEST/g, 'W').replace(/\s+/g, '')
  return (FACINGS as readonly string[]).includes(word) ? (word as Facing) : null
}

/** "40' WIDE ROAD", "30 FT RD", "12 M ROAD", "ROAD 40'" → width in feet. */
export function parseRoadWidth(text: string): number | null {
  const s = text.replace(/[’′]/g, "'")
  const m = /(\d+(?:\.\d+)?)\s*('|ft\.?|feet|m\b|mtrs?|meters?|metres?)?\s*(?:-|\s)?(?:wide\s*)?(?:road|rd\b)/i.exec(s)
    ?? /(?:road|rd\b)\s*(?:width\s*)?:?\s*(\d+(?:\.\d+)?)\s*('|ft\.?|feet|m\b|mtrs?|meters?|metres?)?/i.exec(s)
  if (!m) return null
  const v = Number(m[1]), unit = (m[2] ?? '').toLowerCase()
  const ft = /^m/.test(unit) ? v * FT_PER.m : v
  return ft >= 6 && ft <= 400 ? r2(ft) : null
}

// ---- Per-plot attributes (stored on plot_map_shapes.attrs) --------------------------------------------------------------
export interface ShapeAttrs {
  /** Dimensions as printed, e.g. "30'x40'". */
  dims?: string
  /** Side lengths in feet from the printed dimensions. */
  sidesFt?: number[]
  /** Area as printed, e.g. "133.33 Sq.Yds". */
  areaText?: string
  /** Printed area in square feet. */
  areaSqft?: number
  facing?: Facing
  /** Width in feet of the road the plot faces. */
  roadFt?: number
  corner?: boolean
}
export const ATTRS_MAX_BYTES = 1500

/** Anything from a client or the AI → a safe, small attrs object (unknown keys and bad values dropped). */
export function cleanAttrs(raw: unknown): ShapeAttrs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const o = raw as Record<string, unknown>
  const out: ShapeAttrs = {}
  const text = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, n) : undefined)
  const pos = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? r2(v) : undefined)
  const dims = text(o.dims, 40); if (dims) out.dims = dims
  if (Array.isArray(o.sidesFt) && (o.sidesFt.length === 2 || o.sidesFt.length === 4)) {
    const s = o.sidesFt.map((v) => pos(v, 5000))
    if (s.every((v) => v !== undefined)) out.sidesFt = s as number[]
  }
  const areaText = text(o.areaText, 40); if (areaText) out.areaText = areaText
  const a = pos(o.areaSqft, 50_000_000); if (a) out.areaSqft = a
  const f = typeof o.facing === 'string' ? parseFacing(o.facing) : null; if (f) out.facing = f
  const rd = pos(o.roadFt, 400); if (rd) out.roadFt = rd
  if (o.corner === true) out.corner = true
  return out
}

/** What the AI printed next to one plot → attrs (written text kept, numbers parsed). */
export function attrsFromText(t: { dims?: string | null; area?: string | null; facing?: string | null; road?: string | null }): ShapeAttrs {
  const out: ShapeAttrs = {}
  if (t.dims) { const d = parseDimensions(t.dims); if (d) { out.dims = t.dims.trim().slice(0, 40); out.sidesFt = d.sidesFt } }
  if (t.area) { const a = parseArea(t.area); if (a) { out.areaText = t.area.trim().slice(0, 40); out.areaSqft = r2(a.sqft) } }
  if (!out.areaSqft && out.sidesFt) out.areaSqft = parseDimensions(out.dims!)!.areaSqft
  const f = parseFacing(t.facing); if (f) out.facing = f
  if (t.road) { const w = parseRoadWidth(t.road) ?? parseLength(t.road); if (w && w >= 6 && w <= 400) out.roadFt = r2(w) }
  return out
}

// ---- Scale ---------------------------------------------------------------------------------------------------------------
/** Feet per picture pixel on a W×H page. Pixels are square, so one number covers both directions. */
export interface MapScale {
  ftPerPx: number
  width: number
  height: number
  source: 'edge' | 'dimensions'
  /** The edge staff measured (fractions) and its real length. */
  ref?: { a: Pt; b: Pt; lengthFt: number }
  /** From dimensions: how many plots agreed, and their spread (0.02 = within 2%). */
  samples?: number
  spread?: number
}

const pxDist = (a: Pt, b: Pt, W: number, H: number) => Math.hypot((a[0] - b[0]) * W, (a[1] - b[1]) * H)

/** Staff mark one line of known length (e.g. a 40' road edge or a plot side printed 30'). */
export function scaleFromEdge(a: Pt, b: Pt, length: number, unit: LengthUnit, page: { width: number; height: number }): MapScale | null {
  const d = pxDist(a, b, page.width, page.height)
  const ft = length * FT_PER[unit]
  if (!(d >= 5) || !(ft > 0) || ft > 100_000) return null
  return { ftPerPx: ft / d, width: page.width, height: page.height, source: 'edge', ref: { a: [round6(a[0]), round6(a[1])], b: [round6(b[0]), round6(b[1])], lengthFt: r2(ft) } }
}

/** A plot's sides in pixels, paired as (width, depth) for a 4-corner outline: the average of each pair of opposite sides. */
function sidePairPx(points: Pt[], W: number, H: number): [number, number] | null {
  if (points.length !== 4) return null
  const e = [0, 1, 2, 3].map((i) => pxDist(points[i], points[(i + 1) % 4], W, H))
  return [(e[0] + e[2]) / 2, (e[1] + e[3]) / 2]
}

/** The scale the written dimensions imply: each 4-corner plot with "a × b" printed gives two estimates (short side ↔ short
 *  dimension, long ↔ long). The median wins; `spread` is the median relative difference from it. Needs 3 plots. */
export function scaleFromDimensions(shapes: { points: Pt[]; attrs?: ShapeAttrs }[], page: { width: number; height: number }): MapScale | null {
  const est: number[] = []
  for (const s of shapes) {
    const sides = s.attrs?.sidesFt
    if (!sides || sides.length !== 2) continue
    const px = sidePairPx(s.points, page.width, page.height)
    if (!px || px[0] < 4 || px[1] < 4) continue
    const [pa, pb] = [...px].sort((x, y) => x - y), [fa, fb] = [...sides].sort((x, y) => x - y)
    est.push(fa / pa, fb / pb)
  }
  if (est.length < 6) return null
  const med = median(est)
  const spread = median(est.map((v) => Math.abs(v - med) / med))
  return { ftPerPx: med, width: page.width, height: page.height, source: 'dimensions', samples: est.length / 2, spread: Math.round(spread * 1000) / 1000 }
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }

/** A stored scale → valid, or null. The page size is re-checked so a scale never applies to a different picture. */
export function cleanScale(raw: unknown, page: { width: number; height: number }): MapScale | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Partial<MapScale>
  if (typeof o.ftPerPx !== 'number' || !(o.ftPerPx > 0) || o.ftPerPx > 1000) return null
  if (o.width !== page.width || o.height !== page.height) return null
  if (o.source !== 'edge' && o.source !== 'dimensions') return null
  return { ftPerPx: o.ftPerPx, width: page.width, height: page.height, source: o.source, ...(o.ref ? { ref: o.ref } : {}), ...(o.samples ? { samples: o.samples } : {}), ...(o.spread !== undefined ? { spread: o.spread } : {}) }
}

/** An outline's real area in square feet under a scale. */
export function measuredSqft(points: Pt[], s: MapScale): number {
  let a = 0
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) a += (points[j][0] * s.width) * (points[i][1] * s.height) - (points[i][0] * s.width) * (points[j][1] * s.height)
  return r2((Math.abs(a) / 2) * s.ftPerPx * s.ftPerPx)
}
/** An outline's side lengths in feet under a scale (in drawing order). */
export const measuredSidesFt = (points: Pt[], s: MapScale): number[] =>
  points.map((p, i) => r2(pxDist(p, points[(i + 1) % points.length], s.width, s.height) * s.ftPerPx))

export const toUnit = (sqft: number, unit: AreaUnit) => r2(sqft / SQFT_PER[unit])

// ---- Roads -----------------------------------------------------------------------------------------------------------------
export interface RoadLabel { at: Pt; widthFt: number }
/** Each plot's nearest written road width within reach (a plot faces the road printed closest to it). */
export function nearestRoad(centre: Pt, roads: RoadLabel[], reach: number): number | null {
  let best: number | null = null, bd = reach
  for (const r of roads) { const d = Math.hypot(r.at[0] - centre[0], r.at[1] - centre[1]); if (d < bd) { bd = d; best = r.widthFt } }
  return best
}

// ---- Reconciliation with the inventory sheet ----------------------------------------------------------------------------
export interface SheetUnit { id: string; unit_number: string; area_value: number | null; area_unit: string | null; plot_area?: number | null; plot_dimensions?: string | null; facing?: string | null; road_width_ft?: number | null }
export interface MapPlot { label: string; points: Pt[]; attrs?: ShapeAttrs; unitId?: string | null }
export type RecIssue = 'area' | 'dims' | 'facing' | 'road' | 'measured' | 'not_in_sheet'
export interface RecRow {
  label: string
  unitId: string | null
  /** Areas in square feet: printed on the map, measured from the outline (needs a scale), and from the sheet. */
  mapSqft: number | null
  measuredSqft: number | null
  sheetSqft: number | null
  /** Largest relative difference between the sheet and the map (printed, else measured). */
  diff: number | null
  mapFacing: Facing | null
  sheetFacing: Facing | null
  issues: RecIssue[]
}
export interface Reconciliation { rows: RecRow[]; missingOnMap: { id: string; unit_number: string }[]; ok: number; flagged: number; tolerance: number }

/** The sheet's area for a unit in square feet: plot area first (land), else the unit's area in its own unit. */
export function sheetSqft(u: SheetUnit): number | null {
  const unit = (u.area_unit ?? 'sqft').toLowerCase()
  const k: AreaUnit = (areaUnitOf(unit) ?? (unit === 'acres' ? 'acre' : 'sqft'))
  if (u.plot_area && u.plot_area > 0) return r2(u.plot_area * SQFT_PER[k])
  if (u.area_value && u.area_value > 0) return r2(u.area_value * SQFT_PER[k])
  if (u.plot_dimensions) return parseDimensions(u.plot_dimensions)?.areaSqft ?? null
  return null
}

/** Each map plot against its inventory unit (by confirmed link, else by plot number): area, dimensions, facing and road width
 *  must agree within `tolerance` (3% by default; measured outlines get 2.5× that, since drawings are not survey plans). */
export function reconcile(plots: MapPlot[], units: SheetUnit[], scale: MapScale | null, tolerance = 0.03): Reconciliation {
  const byId = new Map(units.map((u) => [u.id, u]))
  const byKey = new Map<string, SheetUnit>()
  for (const u of units) { const k = looseKey(u.unit_number); if (k && !byKey.has(k)) byKey.set(k, u) }
  const used = new Set<string>()
  const rows: RecRow[] = []
  const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(a, b)
  for (const p of plots) {
    if (/^unnumbered/i.test(p.label)) continue
    const u = (p.unitId && byId.get(p.unitId)) || byKey.get(looseKey(p.label)) || null
    if (u) used.add(u.id)
    const mapSqft = p.attrs?.areaSqft ?? null
    const meas = scale ? measuredSqft(p.points, scale) : null
    const sheet = u ? sheetSqft(u) : null
    const issues: RecIssue[] = []
    let diff: number | null = null
    if (!u) issues.push('not_in_sheet')
    if (sheet && mapSqft) { diff = rel(sheet, mapSqft); if (diff > tolerance) issues.push('area') }
    else if (sheet && meas) { diff = rel(sheet, meas); if (diff > tolerance * 2.5) issues.push('measured') }
    if (mapSqft && meas && rel(mapSqft, meas) > tolerance * 2.5 && !issues.includes('measured')) issues.push('measured')
    const sd = u?.plot_dimensions ? parseDimensions(u.plot_dimensions) : null
    if (sd && p.attrs?.sidesFt && p.attrs.sidesFt.length === sd.sidesFt.length) {
      const a = [...sd.sidesFt].sort((x, y) => x - y), b = [...p.attrs.sidesFt].sort((x, y) => x - y)
      if (a.some((v, i) => rel(v, b[i]) > tolerance)) issues.push('dims')
    }
    const sheetFacing = parseFacing(u?.facing ?? null), mapFacing = p.attrs?.facing ?? null
    if (sheetFacing && mapFacing && sheetFacing !== mapFacing) issues.push('facing')
    if (u?.road_width_ft && p.attrs?.roadFt && rel(u.road_width_ft, p.attrs.roadFt) > tolerance) issues.push('road')
    rows.push({ label: p.label, unitId: u?.id ?? null, mapSqft, measuredSqft: meas, sheetSqft: sheet, diff: diff === null ? null : Math.round(diff * 1000) / 1000, mapFacing, sheetFacing, issues })
  }
  const missingOnMap = units.filter((u) => !used.has(u.id)).map((u) => ({ id: u.id, unit_number: u.unit_number }))
  const flagged = rows.filter((r) => r.issues.length).length
  return { rows, missingOnMap, ok: rows.length - flagged, flagged, tolerance }
}

// ---- What a version stores (plot_map_versions.measure) -------------------------------------------------------------------
export interface VersionMeasure { scale?: MapScale; roads?: RoadLabel[] }
export const MEASURE_MAX_ROADS = 400

/** A stored or submitted measure → valid for this page (bad parts dropped). */
export function cleanMeasure(raw: unknown, page: { width: number; height: number }): VersionMeasure {
  if (!raw || typeof raw !== 'object') return {}
  const o = raw as { scale?: unknown; roads?: unknown }
  const out: VersionMeasure = {}
  const scale = cleanScale(o.scale, page); if (scale) out.scale = scale
  if (Array.isArray(o.roads)) {
    const roads: RoadLabel[] = []
    for (const r of o.roads.slice(0, MEASURE_MAX_ROADS) as { at?: unknown; widthFt?: unknown }[]) {
      const at = r?.at
      if (!Array.isArray(at) || at.length !== 2 || !at.every((n) => typeof n === 'number' && n >= 0 && n <= 1)) continue
      if (typeof r.widthFt !== 'number' || !(r.widthFt >= 6 && r.widthFt <= 400)) continue
      roads.push({ at: [round6(at[0]), round6(at[1])], widthFt: r2(r.widthFt) })
    }
    if (roads.length) out.roads = roads
  }
  return out
}
