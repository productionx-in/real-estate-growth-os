// components/marketing/visual/inventory-data.ts — sample data behind the landing page's inventory preview. Every figure is
// illustrative (a sample rate × a sample area); the cost sheet shape matches the real one (base, plus charges, total).
export type St = 'open' | 'hold' | 'booked'
export const LABEL: Record<St, string> = { open: 'Open', hold: 'Hold', booked: 'Booked' }

// ── Apartments: one floor, four flats around a core, floors 5–7 ───────────────────────────────────────────────────────
export interface Flat { id: string; floor: number; pos: 'NW' | 'NE' | 'SW' | 'SE'; type: string; sqft: number; facing: 'North' | 'South'; st: St; gardenPlc: boolean }
const FLAT_SHAPE = [
  { n: '01', pos: 'NW', type: '3 BHK', sqft: 1420, facing: 'North', gardenPlc: true },
  { n: '02', pos: 'NE', type: '2 BHK', sqft: 1080, facing: 'North', gardenPlc: true },
  { n: '03', pos: 'SW', type: '3 BHK', sqft: 1420, facing: 'South', gardenPlc: false },
  { n: '04', pos: 'SE', type: '2 BHK', sqft: 1080, facing: 'South', gardenPlc: false },
] as const
const FLAT_ST: Record<number, St[]> = {
  5: ['open', 'booked', 'open', 'hold'],
  6: ['booked', 'open', 'open', 'booked'],
  7: ['hold', 'open', 'booked', 'open'],
}
export const FLOORS = [5, 6, 7]
export const flatsOn = (floor: number): Flat[] => FLAT_SHAPE.map((f, i) => ({ id: `0${floor}${f.n}`, floor, pos: f.pos, type: f.type, sqft: f.sqft, facing: f.facing, st: FLAT_ST[floor][i], gardenPlc: f.gardenPlc }))
export const SAMPLE_RATE_SQFT = 5_800
export const FLOOR_RISE_PER_FLOOR = 20_000
export const GARDEN_PLC = 150_000
export function flatSheet(f: Flat): { rows: [string, string][]; base: number; extras: [string, number][] } {
  return {
    rows: [['Type', `${f.type} · ${f.sqft.toLocaleString('en-IN')} sq ft`], ['Facing', f.facing], ['Rate', `₹${SAMPLE_RATE_SQFT.toLocaleString('en-IN')} / sq ft`]],
    base: f.sqft * SAMPLE_RATE_SQFT,
    extras: [['Floor rise', FLOOR_RISE_PER_FLOOR * f.floor], ...(f.gardenPlc ? [['Garden-view PLC', GARDEN_PLC] as [string, number]] : [])],
  }
}

// ── Villa plots: two rows of plots on a 50 ft main road, a 30 ft cross road, a park roundabout and a park ──────────────
export const PX_PER_FT = 1.6
export interface Plot {
  id: string; x: number; y: number; w: number; d: number
  row: 'N' | 'S'            // N: plot sits north of the main road (faces south); S: south of it (faces north)
  cut?: 'br' | 'tr' | 'bl' | 'tl'   // angled corner at the junction
  parkSide?: boolean        // borders the park
  st: St
}
const ST: Record<string, St> = { 'P-14': 'booked', 'P-15': 'open', 'P-16': 'open', 'P-17': 'hold', 'P-21': 'open', 'P-22': 'booked', 'P-23': 'open', 'P-24': 'open', 'P-31': 'hold', 'P-32': 'booked', 'P-33': 'open', 'P-34': 'open' }
export const ROAD_TOP = 104, ROAD_BOTTOM = 184
const north = (id: string, x: number, w: number, d: number, extra: Partial<Plot> = {}): Plot => ({ id, x, y: ROAD_TOP - d, w, d, row: 'N', st: ST[id], ...extra })
const south = (id: string, x: number, w: number, d: number, extra: Partial<Plot> = {}): Plot => ({ id, x, y: ROAD_BOTTOM, w, d, row: 'S', st: ST[id], ...extra })
export const PLOTS: Plot[] = [
  north('P-14', 20, 64, 96), north('P-15', 84, 64, 80), north('P-16', 148, 48, 80), north('P-17', 196, 64, 80, { cut: 'br' }),
  south('P-21', 20, 64, 80), south('P-22', 84, 48, 80), south('P-23', 132, 64, 96), south('P-24', 196, 64, 80, { cut: 'tr' }),
  north('P-31', 312, 72, 80, { cut: 'bl' }), north('P-32', 384, 72, 80, { parkSide: true }),
  south('P-33', 312, 72, 80, { cut: 'tl' }), south('P-34', 384, 72, 96, { parkSide: true }),
]
const CUT = 14
export function plotPoints(p: Plot): string {
  const { x, y, w, d } = p
  const pts: [number, number][] = [[x, y], [x + w, y], [x + w, y + d], [x, y + d]]
  if (p.cut === 'br') pts.splice(2, 1, [x + w, y + d - CUT], [x + w - CUT, y + d])
  if (p.cut === 'tr') pts.splice(1, 1, [x + w - CUT, y], [x + w, y + CUT])
  if (p.cut === 'bl') pts.splice(3, 1, [x + CUT, y + d], [x, y + d - CUT])
  if (p.cut === 'tl') pts.splice(0, 1, [x, y + CUT], [x + CUT, y])
  return pts.map((q) => q.join(',')).join(' ')
}
export const ft = (px: number) => Math.round(px / PX_PER_FT)
export const plotSqYd = (p: Plot) => Math.round((ft(p.w) * ft(p.d)) / 9)
/** The edge on the 50 ft main road, as [x1, x2, y] (shortened where an angled corner cuts it). */
export function frontage(p: Plot): [number, number, number] {
  const y = p.row === 'N' ? ROAD_TOP : ROAD_BOTTOM
  const x1 = p.x + (p.cut === 'bl' || p.cut === 'tl' ? CUT : 0)
  const x2 = p.x + p.w - (p.cut === 'br' || p.cut === 'tr' ? CUT : 0)
  return [x1, x2, y]
}
export const isCorner = (p: Plot) => !!p.cut
export const SAMPLE_RATE_SQYD = 24_000
export const CORNER_PLC = 250_000
export const PARK_PLC = 120_000
export function plotSheet(p: Plot): { rows: [string, string][]; base: number; extras: [string, number][] } {
  const [x1, x2] = frontage(p)
  return {
    rows: [
      ['Size', `${ft(p.w)} × ${ft(p.d)} ft · ${plotSqYd(p)} Sq.Yds`],
      ['Facing', `${p.row === 'N' ? 'South' : 'North'}${isCorner(p) ? ' · corner' : ''}`],
      ['Road frontage', `${ft(x2 - x1)} ft on the 50 ft road${isCorner(p) ? ` + ${ft(p.d)} ft on the 30 ft road` : ''}`],
      ['Rate', `₹${SAMPLE_RATE_SQYD.toLocaleString('en-IN')} / Sq.Yd`],
    ],
    base: plotSqYd(p) * SAMPLE_RATE_SQYD,
    extras: [...(isCorner(p) ? [['Corner PLC', CORNER_PLC] as [string, number]] : []), ...(p.parkSide ? [['Park-facing PLC', PARK_PLC] as [string, number]] : [])],
  }
}

export const inr = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n)
export interface Sheet { rows: [string, string][]; base: number; extras: [string, number][] }
export const sheetTotal = (s: Sheet) => s.base + s.extras.reduce((a, [, v]) => a + v, 0)
