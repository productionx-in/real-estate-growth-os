// lib/plots/satellite.ts — pinning a plot layout to the ground by its FOUR corners (20260151). The drawing's top-left (nw),
// top-right (ne), bottom-right (se) and bottom-left (sw) are tied to latitude/longitude; the drawing is placed on the
// satellite map by the projective transform (homography) that carries those four points, so rotation, scale, skew and
// perspective of a real site are all covered. Over a site (a few km) lat/lng is treated as a flat plane, which is
// accurate to centimetres. Pure: no network, no browser (tests/satellite-alignment.test.mjs).
import { applyH, isConvexQuad, quadArea, squareToQuad, type Quad } from './warp'

export interface LatLng { lat: number; lng: number }
export interface SatCorners { nw: LatLng; ne: LatLng; se: LatLng; sw: LatLng }
export const CORNER_KEYS = ['nw', 'ne', 'se', 'sw'] as const
export type CornerKey = (typeof CORNER_KEYS)[number]
export const OPACITY_DEFAULT = 0.85
export const OPACITY_MIN = 0.1
export const OPACITY_MAX = 1
/** A layout smaller than this (one edge, metres) or larger (any edge) cannot be a real site. */
export const MIN_EDGE_M = 2
export const MAX_EDGE_M = 20_000
export const MIN_AREA_M2 = 25

const M_PER_DEG = 111_320
const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const okLatLng = (v: unknown): v is LatLng => !!v && typeof v === 'object' && isNum((v as LatLng).lat) && isNum((v as LatLng).lng) && Math.abs((v as LatLng).lat) <= 90 && Math.abs((v as LatLng).lng) <= 180
const r7 = (n: number) => Math.round(n * 1e7) / 1e7

/** Metres east (x) and south (y, so screen-like: y grows downwards) of `origin`. */
export function toMetres(origin: LatLng, p: LatLng): [number, number] {
  return [(p.lng - origin.lng) * Math.cos((origin.lat * Math.PI) / 180) * M_PER_DEG, -(p.lat - origin.lat) * M_PER_DEG]
}
export function fromMetres(origin: LatLng, x: number, y: number): LatLng {
  return { lat: origin.lat - y / M_PER_DEG, lng: origin.lng + x / (Math.cos((origin.lat * Math.PI) / 180) * M_PER_DEG) }
}
const quadOf = (c: SatCorners): Quad => CORNER_KEYS.map((k) => toMetres(c.nw, c[k])) as Quad

export type CornerProblem = 'missing' | 'range' | 'too_small' | 'too_large' | 'crossed' | 'mirrored' | 'duplicate'
/** Why four corners cannot place a layout (null = they can). */
export function cornerProblem(v: unknown): CornerProblem | null {
  if (!v || typeof v !== 'object') return 'missing'
  const c = v as Record<string, unknown>
  if (!CORNER_KEYS.every((k) => c[k] !== undefined)) return 'missing'
  if (!CORNER_KEYS.every((k) => okLatLng(c[k]))) return 'range'
  const sc = c as unknown as SatCorners
  const q = quadOf(sc)
  const edge = (i: number) => Math.hypot(q[i][0] - q[(i + 1) % 4][0], q[i][1] - q[(i + 1) % 4][1])
  const edges = [0, 1, 2, 3].map(edge)
  if (Math.min(...edges) < MIN_EDGE_M) return 'duplicate'
  if (Math.max(...edges) > MAX_EDGE_M) return 'too_large'
  // TL→TR→BR→BL must turn the same way (clockwise with y down). The wrong way round means the drawing would be mirrored.
  const rev = [q[0], q[3], q[2], q[1]] as Quad
  if (!isConvexQuad(q)) return isConvexQuad(rev) ? 'mirrored' : 'crossed'
  if (quadArea(q) < MIN_AREA_M2) return 'too_small'
  return null
}

/** Valid corners, rounded to 7 places (about a centimetre), or null. */
export function cleanSatelliteCorners(v: unknown): SatCorners | null {
  if (cornerProblem(v)) return null
  const c = v as SatCorners
  const round = (p: LatLng): LatLng => ({ lat: r7(p.lat), lng: r7(p.lng) })
  return { nw: round(c.nw), ne: round(c.ne), se: round(c.se), sw: round(c.sw) }
}

export const PROBLEM_TEXT: Record<CornerProblem, string> = {
  missing: 'All four corners are needed.',
  range: 'A corner is not a valid latitude and longitude.',
  too_small: 'The corners enclose almost no ground. Move them further apart.',
  too_large: 'The corners are more than 20 km apart. Pull them in to the site.',
  crossed: 'The corners cross over each other. Keep them in order around the site.',
  mirrored: 'The corners run the wrong way round, which would flip the drawing. Keep NW, NE, SE, SW going clockwise.',
  duplicate: 'Two corners sit on top of each other. Move them apart.',
}

export function cleanOpacity(v: unknown): number {
  const n = typeof v === 'string' ? Number(v) : v
  if (!isNum(n)) return OPACITY_DEFAULT
  return Math.round(Math.min(OPACITY_MAX, Math.max(OPACITY_MIN, n)) * 100) / 100
}
export const isValidOpacity = (v: unknown) => isNum(v) && v >= OPACITY_MIN && v <= OPACITY_MAX

/** Old three-corner pins (20260118: tl, tr, bl as [lat, lng]) as four corners; se completes the parallelogram. */
export function fromLegacyCorners(v: unknown): SatCorners | null {
  if (!v || typeof v !== 'object') return null
  const g = v as Record<string, unknown>
  const pt = (a: unknown): LatLng | null => (Array.isArray(a) && a.length === 2 && isNum(a[0]) && isNum(a[1]) ? { lat: a[0], lng: a[1] } : null)
  const tl = pt(g.tl), tr = pt(g.tr), bl = pt(g.bl)
  if (!tl || !tr || !bl) return null
  return cleanSatelliteCorners({ nw: tl, ne: tr, se: { lat: tr.lat + bl.lat - tl.lat, lng: tr.lng + bl.lng - tl.lng }, sw: bl })
}

/** A starting placement: the drawing's aspect ratio, about `widthM` metres wide, centred on the site, north up. */
export function defaultSatelliteCorners(center: LatLng, viewBox: string, widthM = 300): SatCorners {
  const [, , w, h] = viewBox.split(/[\s,]+/).map(Number)
  const ratio = w > 0 && h > 0 ? h / w : 0.75
  const hw = widthM / 2, hh = (widthM * ratio) / 2
  const at = (x: number, y: number) => fromMetres(center, x, y)
  return { nw: at(-hw, -hh), ne: at(hw, -hh), se: at(hw, hh), sw: at(-hw, hh) }
}

/** The homography taking the unit square (the drawing as [0..1] × [0..1], y down) to the corners' local metres. */
const unitToLocal = (c: SatCorners) => squareToQuad(quadOf(c))
const invert3 = (m: number[]): number[] | null => {
  const [a, b, c, d, e, f, g, h, i] = m
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g
  const det = a * A + b * B + c * C
  if (Math.abs(det) < 1e-18) return null
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det]
}

/** A point of the drawing, as fractions of its width and height (0..1, y down), to its place on the ground. */
export function unitToGps(c: SatCorners, u: number, v: number): LatLng {
  const [x, y] = applyH(unitToLocal(c), u, v)
  return fromMetres(c.nw, x, y)
}
/** The reverse: a place on the ground to fractions of the drawing (outside 0..1 means off the layout). */
export function gpsToUnit(c: SatCorners, p: LatLng): [number, number] | null {
  const inv = invert3(unitToLocal(c))
  if (!inv) return null
  const [x, y] = toMetres(c.nw, p)
  return applyH(inv, x, y) as [number, number]
}

/** CSS `matrix3d(...)` that places an SVG of `viewBox` (origin 0,0, transform-origin 0 0) so its corners land on four
 *  screen points (nw, ne, se, sw order). Column-major, as CSS wants it. Null when the points cannot hold a drawing. */
export function matrix3dFor(viewBox: string, pts: [Pt2, Pt2, Pt2, Pt2]): string | null {
  const [, , w, h] = viewBox.split(/[\s,]+/).map(Number)
  if (!(w > 0) || !(h > 0)) return null
  const m = squareToQuad(pts.map((p) => [p.x, p.y]) as Quad)
  if (!m.every(Number.isFinite)) return null
  const a = m[0] / w, b = m[1] / h, c = m[2], d = m[3] / w, e = m[4] / h, f = m[5], g = m[6] / w, k = m[7] / h
  return `matrix3d(${[a, d, 0, g, b, e, 0, k, 0, 0, 1, 0, c, f, 0, 1].map((n) => +n.toPrecision(12)).join(',')})`
}
export interface Pt2 { x: number; y: number }

/** "17.4401, 78.3489", "17.4401 78.3489", "17.4401°N 78.3489°E", or a pasted Google Maps pair. Null if not coordinates. */
export function parseCoordinates(text: string): LatLng | null {
  const s = text.trim()
  if (!s || s.length > 80) return null
  const m = /^(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?$/i.exec(s)
  if (!m) return null
  let lat = Number(m[1]), lng = Number(m[3])
  if (m[2]?.toUpperCase() === 'S') lat = -Math.abs(lat)
  if (m[4]?.toUpperCase() === 'W') lng = -Math.abs(lng)
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat: r7(lat), lng: r7(lng) } : null
}

/** The same four corners moved so the layout is centred on `centre`, keeping its size, rotation and shape. */
export function recentre(c: SatCorners, centre: LatLng): SatCorners {
  const mid = unitToGps(c, 0.5, 0.5)
  const mv = (p: LatLng): LatLng => { const [x, y] = toMetres(mid, p); return fromMetres(centre, x, y) }
  return { nw: mv(c.nw), ne: mv(c.ne), se: mv(c.se), sw: mv(c.sw) }
}

export const ESRI_ATTRIBUTION = 'Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community'
export const ESRI_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'

/** Plot status → semantic colour token, for the satellite view when the page gives none. */
export const STATUS_COLORS: Record<string, string> = {
  available: 'var(--success)', on_hold: 'var(--warning)', reserved: 'var(--warning)', booked: 'var(--danger)', sold: 'var(--danger)', blocked: 'var(--foreground-subtle)',
}
