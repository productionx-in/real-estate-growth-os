// lib/plots/towers.ts — apartment towers from inventory: which tower, floor and stack position a unit sits at. Pure.
// Units are numbered every way builders do: `1402`, `A-1402`, `T1-1402`, `A1402`, `G02`. The stored tower_name and
// floor_number win; the unit number fills the gaps. The "stack" is the vertical column of flats (…01, …02) that a
// typical floor plan repeats on every floor, so one mapped outline can be bound to a whole floor range.
import { costSheet, type Charge, type CostSheet } from '@/lib/calculators/finance'

export interface UnitStack { tower: string | null; floor: number | null; stack: string | null }

const GROUND = '(?:UG|LG|GF|G)'
const GROUND_RE = new RegExp(`^(?:([A-Z]+\\d{0,2})[-_\\s/])?${GROUND}[-_\\s]?(\\d{1,3}[A-Z]?)$`)
const NUM_RE = /^(?:([A-Z]{1,6}\d{0,2})[-_\s/])?([A-Z]?)(\d{1,5})([A-Z]?)$/

/** Leading zeros do not matter ("01" is the same flat position as "1401"'s "01"); a letter suffix (14A) does. */
export function normStack(s: string | null | undefined): string | null {
  const t = (s ?? '').trim().toUpperCase().replace(/[^0-9A-Z]/g, '')
  if (!t) return null
  const m = /^(\d+)([A-Z]*)$/.exec(t)
  if (!m) return t
  return `${String(Number(m[1]))}${m[2]}`
}

/** "Tower A", "TOWER-A", "Block A", "A" → "A"; "T1", "Tower 1" → "1". The key two spellings of one tower share. */
export function normTower(name: string | null | undefined): string | null {
  let t = (name ?? '').trim().toUpperCase()
  if (!t) return null
  t = t.replace(/\b(TOWER|TWR|BLOCK|BLK|WING)\b/g, ' ').replace(/[^0-9A-Z]/g, '')
  const m = /^T(\d+)$/.exec(t)
  if (m) t = m[1]
  return t || null
}

/** Where a unit number says it sits. `floorNumber` (when stored) settles the floor; the number then gives the stack. */
export function parseUnitStack(unitNumber: string, floorNumber?: number | null): UnitStack {
  const raw = (unitNumber ?? '').trim().toUpperCase()
  const known = floorNumber != null && Number.isFinite(floorNumber) ? Math.trunc(floorNumber) : null
  if (!raw) return { tower: null, floor: known, stack: null }

  const g = GROUND_RE.exec(raw)
  if (g) return { tower: normTower(g[1]), floor: 0, stack: normStack(g[2]) }

  const m = NUM_RE.exec(raw)
  if (!m) return { tower: null, floor: known, stack: null }
  const [, sepPrefix, letter, digits, suffix] = m
  // A letter straight before three or more digits is a tower code ("A1402"); before one or two it is part of the number.
  const tower = sepPrefix ? normTower(sepPrefix) : letter && digits.length >= 3 ? normTower(letter) : null
  const letterIsTower = !sepPrefix && letter && digits.length >= 3
  const tail = suffix || (letter && !letterIsTower && !sepPrefix ? letter : '')
  const d = digits

  if (known != null) {
    const fs = String(known)
    if (known === 0 && d.length >= 1) return { tower, floor: 0, stack: normStack(d.replace(/^0+(?=\d)/, '') + tail) }
    if (d.startsWith(fs) && d.length > fs.length) return { tower, floor: known, stack: normStack(d.slice(fs.length) + tail) }
    return { tower, floor: known, stack: normStack(d.slice(-2) + tail) }
  }
  if (d.length >= 3) return { tower, floor: Number(d.slice(0, -2)), stack: normStack(d.slice(-2) + tail) }
  return { tower, floor: null, stack: normStack(d + tail) }
}

export interface TowerUnit {
  id: string; unitNumber: string; status: string; category: string
  towerName: string | null; floorNumber: number | null
  area: number | null; areaUnit: string | null; facing: string | null; corner: boolean
  bhk: string | null; price: number | null; rate: number | null
}
export interface PlacedUnit extends TowerUnit { floor: number; stack: string | null }
export interface FloorRow { floor: number; label: string; units: PlacedUnit[] }
export interface TowerModel { key: string; label: string; floors: FloorRow[]; units: number }
export interface TowerSet { towers: TowerModel[]; unplaced: number }

const FLAT_CATEGORIES = new Set(['apartments', 'mixed_use', 'commercial_sale'])

export const floorLabel = (f: number) => (f === 0 ? 'Ground' : `Floor ${String(f).padStart(2, '0')}`)

/** Is this a tower unit? Tower or floor stored, or a flat/commercial unit whose number carries a floor. Plots never are. */
export function isTowerUnit(u: Pick<TowerUnit, 'unitNumber' | 'category' | 'towerName' | 'floorNumber'>): boolean {
  if ((u.towerName ?? '').trim() || u.floorNumber != null) return true
  return FLAT_CATEGORIES.has(u.category) && parseUnitStack(u.unitNumber, null).floor != null
}

const cmpStack = (a: string | null, b: string | null) => {
  const na = parseInt(a ?? '', 10), nb = parseInt(b ?? '', 10)
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb
  return (a ?? '').localeCompare(b ?? '', undefined, { numeric: true })
}

/** Towers (sorted), each with floors highest first and flats left to right by stack. */
export function buildTowers(units: TowerUnit[]): TowerSet {
  const by = new Map<string, { label: string; floors: Map<number, PlacedUnit[]> }>()
  let unplaced = 0
  for (const u of units) {
    if (!isTowerUnit(u)) continue
    const p = parseUnitStack(u.unitNumber, u.floorNumber)
    const floor = u.floorNumber ?? p.floor
    if (floor == null) { unplaced++; continue }
    const key = normTower(u.towerName) ?? p.tower ?? ''
    const label = (u.towerName ?? '').trim() || (key ? `Tower ${key}` : 'Tower')
    const t = by.get(key) ?? { label, floors: new Map<number, PlacedUnit[]>() }
    const row = t.floors.get(floor) ?? []
    row.push({ ...u, floor, stack: p.stack })
    t.floors.set(floor, row)
    by.set(key, t)
  }
  const towers: TowerModel[] = [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([key, t]) => {
      const floors = [...t.floors.entries()].sort((a, b) => b[0] - a[0]).map(([floor, us]) => ({
        floor, label: floorLabel(floor), units: us.sort((a, b) => cmpStack(a.stack, b.stack) || a.unitNumber.localeCompare(b.unitNumber, undefined, { numeric: true })),
      }))
      return { key, label: t.label, floors, units: floors.reduce((n, f) => n + f.units.length, 0) }
    })
  return { towers, unplaced }
}

/** Flat positions across a tower, left to right — the columns the matrix and plates share. */
export function towerStacks(t: TowerModel): string[] {
  const s = new Set<string>()
  for (const f of t.floors) for (const u of f.units) if (u.stack) s.add(u.stack)
  return [...s].sort(cmpStack)
}

/** The unit at (floor, stack) in a tower, for overlaying a typical floor plan's outlines. */
export function unitAt(t: TowerModel, floor: number, stack: string | null): PlacedUnit | null {
  const key = normStack(stack)
  if (key == null) return null
  return t.floors.find((f) => f.floor === floor)?.units.find((u) => u.stack === key) ?? null
}

/** A floor plan is bound to floors from..to (inclusive). */
export const inFloorRange = (floor: number, from: number | null, to: number | null) =>
  from != null && to != null && floor >= Math.min(from, to) && floor <= Math.max(from, to)

export interface QuoteSettings { gstPct: number; stampDutyPct: number; registrationPct: number; charges: Charge[] }
export interface QuoteBasis { area: number; rate: number }
export interface LiveCost { sheet: CostSheet; base: number; floorRise: number; plc: number; other: number; gst: number; total: number }

/** Base + floor rise + PLC + (workspace charges) + GST for one unit; premiums are the PLC lines the quote API returns. */
export function liveCost(basis: QuoteBasis, premiums: Charge[], settings: QuoteSettings): LiveCost {
  const sheet = costSheet({ area: basis.area, rate: basis.rate, charges: [...premiums, ...settings.charges], gstPct: settings.gstPct, stampDutyPct: settings.stampDutyPct, registrationPct: settings.registrationPct })
  let floorRise = 0, plc = 0, other = 0
  const premiumLabels = new Set(premiums.map((p) => p.label))
  for (const l of sheet.lines) {
    if (/^Floor rise/i.test(l.label)) floorRise += l.amount
    else if (premiumLabels.has(l.label)) plc += l.amount
    else other += l.amount
  }
  return { sheet, base: sheet.base, floorRise, plc, other, gst: sheet.gst, total: sheet.total }
}
