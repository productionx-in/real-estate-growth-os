// lib/calculators/plc.ts — preferential location charges (PLC) for one unit, from the workspace's rules
// (Settings → Calculators): a corner premium, an East- or North-facing premium, and floor rise above a set floor.
// Each is an amount per unit of area, so a quote adds it to the cost sheet as a per-area charge. Pure.
import type { Charge } from '@/lib/calculators/finance'

export interface PlcRules {
  /** ₹ per area unit for a corner plot or unit. */
  cornerPerArea: number
  /** ₹ per area unit when the unit faces East (incl. North-East / South-East). */
  eastFacingPerArea: number
  /** ₹ per area unit when the unit faces North (incl. North-East / North-West). */
  northFacingPerArea: number
  /** ₹ per area unit for every floor from `floorRiseFrom` upwards. */
  floorRisePerFloorPerArea: number
  /** The first floor that carries floor rise (e.g. 2: floors 2, 3, … each add one step). */
  floorRiseFrom: number
}

export const DEFAULT_PLC: PlcRules = { cornerPerArea: 0, eastFacingPerArea: 0, northFacingPerArea: 0, floorRisePerFloorPerArea: 0, floorRiseFrom: 2 }

export interface PlcUnit { isCorner: boolean; facing: string | null; floor: number | null }

const faces = (facing: string | null, dir: 'east' | 'north') => {
  const f = (facing ?? '').toLowerCase().replace(/[^a-z]/g, '')
  if (!f) return false
  if (dir === 'east') return f.includes('east') || f === 'e' || f === 'ne' || f === 'se'
  return f.includes('north') || f === 'n' || f === 'ne' || f === 'nw'
}

/** The PLC lines that apply to this unit (only non-zero ones), as per-area charges. */
export function unitPremiums(u: PlcUnit, r: PlcRules): Charge[] {
  const out: Charge[] = []
  if (u.isCorner && r.cornerPerArea > 0) out.push({ label: 'Corner PLC', kind: 'per_area', amount: r.cornerPerArea })
  if (faces(u.facing, 'east') && r.eastFacingPerArea > 0) out.push({ label: 'East-facing PLC', kind: 'per_area', amount: r.eastFacingPerArea })
  if (faces(u.facing, 'north') && r.northFacingPerArea > 0) out.push({ label: 'North-facing PLC', kind: 'per_area', amount: r.northFacingPerArea })
  if (u.floor != null && r.floorRisePerFloorPerArea > 0 && u.floor >= r.floorRiseFrom) {
    const steps = u.floor - r.floorRiseFrom + 1
    out.push({ label: `Floor rise (floor ${u.floor})`, kind: 'per_area', amount: Math.round(steps * r.floorRisePerFloorPerArea * 100) / 100 })
  }
  return out
}
