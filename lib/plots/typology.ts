// lib/plots/typology.ts — Virtual Sales Gallery B2, pure rules (no I/O): typology packs, their floor tabs and the
// Room Specifications list. A pack is uploaded once per unit type and shared by every unit of that type (20260143).
import { GALLERY_LIMITS, fitWithin } from './gallery'

export const TYPOLOGY_LIMITS = {
  floorsPerPack: 6,
  roomsPerFloor: 40,
  packsPerProject: 60,
  turntableFrames: { min: 24, max: 36 },
} as const

/** The usual cutaway tabs; a pack may name its own (≤24 characters). */
export const DEFAULT_FLOOR_LABELS = ['Ground', 'First', 'Terrace'] as const

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '')

export interface RoomInput { name: string; dimensions?: string | null; areaSqft?: number | null; note?: string | null; pin?: { x: number; y: number } | null }
export interface RoomRow { name: string; dimensions: string | null; area_sqft: number | null; note: string | null; pin_x: number | null; pin_y: number | null; sort_order: number }

/** Room Specifications as stored rows: trimmed, bounded, pins clamped to the plan, blank names dropped, order kept. */
export function normaliseRooms(input: RoomInput[]): RoomRow[] | { error: string } {
  if (!Array.isArray(input)) return { error: 'Rooms must be a list.' }
  if (input.length > TYPOLOGY_LIMITS.roomsPerFloor) return { error: `A floor can list up to ${TYPOLOGY_LIMITS.roomsPerFloor} rooms.` }
  const rows: RoomRow[] = []
  for (const r of input) {
    const name = clean(r?.name, 60)
    if (!name) continue
    const area = typeof r.areaSqft === 'number' && Number.isFinite(r.areaSqft) ? r.areaSqft : null
    if (area !== null && (area <= 0 || area >= 100000)) return { error: `“${name}”: area must be above 0 and below 100,000 sq ft.` }
    const pin = r.pin && Number.isFinite(r.pin.x) && Number.isFinite(r.pin.y) ? { x: Math.min(1, Math.max(0, r.pin.x)), y: Math.min(1, Math.max(0, r.pin.y)) } : null
    rows.push({
      name,
      dimensions: clean(r.dimensions, 40) || null,
      area_sqft: area === null ? null : Math.round(area * 100) / 100,
      note: clean(r.note, 200) || null,
      pin_x: pin ? Math.round(pin.x * 1e4) / 1e4 : null,
      pin_y: pin ? Math.round(pin.y * 1e4) / 1e4 : null,
      sort_order: rows.length,
    })
  }
  return rows
}

export function validFloorLabel(label: unknown): string | null {
  const l = clean(label, 24)
  return l.length >= 1 ? l : null
}

/** Total of the listed room areas, for the panel's footer (rooms without an area are ignored). */
export const totalRoomArea = (rooms: { area_sqft: number | null }[]) => Math.round(rooms.reduce((s, r) => s + (r.area_sqft ?? 0), 0) * 100) / 100

/** A floor plan is stored as a desktop and a mobile WebP, same limits as the aerial; no page-shape rule (any plan shape). */
export function planSizes(width: number, height: number) {
  return { desktop: fitWithin(width, height, GALLERY_LIMITS.desktopPx), mobile: fitWithin(width, height, GALLERY_LIMITS.mobilePx) }
}

/** Storage names for one floor's plan: <org>/<project>/plan-<visual8>-<floor8>-<stamp>[-m].webp (cache-safe, inside the project's folder). */
export function planPaths(orgId: string, projectId: string, visualId: string, floorId: string, stamp: string) {
  const dir = `${orgId}/${projectId}`, tag = `${visualId.slice(0, 8)}-${floorId.slice(0, 8)}-${stamp}`
  return { desktop: `${dir}/plan-${tag}.webp`, mobile: `${dir}/plan-${tag}-m.webp` }
}

/** Turntable frame file i (0-based) of a prefix: <prefix>-NN.webp, NN zero-padded. */
export const frameName = (prefix: string, i: number) => `${prefix}-${String(i).padStart(2, '0')}.webp`
export const validFrameCount = (n: number) => Number.isInteger(n) && n >= TYPOLOGY_LIMITS.turntableFrames.min && n <= TYPOLOGY_LIMITS.turntableFrames.max

/** Next/previous frame with wrap-around (drag to spin). */
export const wrapFrame = (i: number, count: number) => ((i % count) + count) % count

/** Natural filename order (frame2 before frame10), so a folder of numbered renders spins in the right order. */
export const naturalCompare = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })

/** Storage prefix of a unit type's turntable: <org>/<project>/turn-<visual8>-<stamp> (frames are <prefix>-NN.webp). */
export const turntablePrefix = (orgId: string, projectId: string, visualId: string, stamp: string) => `${orgId}/${projectId}/turn-${visualId.slice(0, 8)}-${stamp}`

/** Turntable frames are stored at most this wide (a turn-around needs no more; 36 of them stay light). */
export const TURNTABLE_MAX_PX = 1280

/** Frame shown after dragging dx pixels from startFrame across a viewer of the given width (one full width = one full turn). */
export const frameAfterDrag = (startFrame: number, dx: number, width: number, count: number) =>
  wrapFrame(startFrame - Math.round((dx / Math.max(1, width)) * count), count)

/** A pin placed by tapping a plan: fractions of the image, clamped to the plan and rounded as stored. */
export function pinFromPoint(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number }): { x: number; y: number } | null {
  if (!(rect.width > 0 && rect.height > 0)) return null
  const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1e4) / 1e4
  return { x: c((clientX - rect.left) / rect.width), y: c((clientY - rect.top) / rect.height) }
}
