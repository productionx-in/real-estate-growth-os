// lib/nearby/index.ts — Nearby & Connectivity, the pure parts: categories, the public filter chips, distance maths, how a
// trip reads on a card ("12 min · 4.3 km") and the one-tap Google Maps directions link. No I/O, so it is unit-tested alone.

export const LANDMARK_CATEGORIES = ['hospital', 'school', 'park', 'transit', 'shopping', 'landmark'] as const
export type LandmarkCategory = (typeof LANDMARK_CATEGORIES)[number]
export type DriveSource = 'google' | 'manual' | 'estimate'

export const CATEGORY_LABELS: Record<LandmarkCategory, string> = {
  hospital: 'Hospital', school: 'School', park: 'Park', transit: 'Transit', shopping: 'Shopping', landmark: 'Landmark',
}

/** The chips on the public drawer. "Parks & Transit" is one chip; landmarks show under All only. */
export const FILTER_CHIPS = [
  { id: 'all', label: 'All', categories: LANDMARK_CATEGORIES },
  { id: 'hospital', label: 'Hospitals', categories: ['hospital'] },
  { id: 'school', label: 'Schools', categories: ['school'] },
  { id: 'park_transit', label: 'Parks & Transit', categories: ['park', 'transit'] },
  { id: 'shopping', label: 'Shopping', categories: ['shopping'] },
] as const satisfies readonly { id: string; label: string; categories: readonly LandmarkCategory[] }[]
export type FilterChipId = (typeof FILTER_CHIPS)[number]['id']

export function filterLandmarks<T extends { category: string }>(items: readonly T[], chip: FilterChipId): T[] {
  const f = FILTER_CHIPS.find((c) => c.id === chip) ?? FILTER_CHIPS[0]
  const allowed: readonly string[] = f.categories
  return items.filter((i) => allowed.includes(i.category))
}

/** Chips worth showing: "All" plus any chip that has at least one place. */
export function visibleChips(items: readonly { category: string }[]) {
  return FILTER_CHIPS.filter((c) => c.id === 'all' || filterLandmarks(items, c.id).length > 0)
}

export const isLandmarkCategory = (v: unknown): v is LandmarkCategory => typeof v === 'string' && (LANDMARK_CATEGORIES as readonly string[]).includes(v)

export interface LatLng { lat: number; lng: number }
export const validLatLng = (p: { lat: unknown; lng: unknown }): p is LatLng => {
  const lat = Number(p.lat), lng = Number(p.lng)
  return p.lat !== null && p.lng !== null && p.lat !== '' && p.lng !== '' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0)
}

/** Great-circle distance in kilometres (Haversine). */
export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371.0088
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

export const round2 = (n: number) => Math.round(n * 100) / 100

/** Roads are longer than the crow flies, and city traffic is slow: a straight line × 1.35 at 28 km/h, at least 1 minute.
 *  Only a fallback (shown with "~"); Google's route replaces it when Auto-fetch has a key. */
export function estimateDriveMinutes(km: number): number {
  return Math.max(1, Math.round(((km * 1.35) / 28) * 60))
}

/** "12 min · 4.3 km", "~12 min · 4.3 km" for an estimate, "4.3 km" with no drive time, "850 m" under a kilometre. */
export function formatTrip(t: { driveMinutes: number | null; distanceKm: number | null; source?: DriveSource }): string {
  const parts: string[] = []
  if (t.driveMinutes != null) parts.push(`${t.source === 'estimate' ? '~' : ''}${formatMinutes(t.driveMinutes)}`)
  if (t.distanceKm != null) parts.push(formatKm(t.distanceKm))
  return parts.join(' · ')
}
export function formatKm(km: number): string {
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`.replace('.0 km', ' km')
}
export function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60), m = min % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

/** Google Maps directions to a point. Opens the Maps app on a phone; nothing about the visitor is sent until they tap. */
export function directionsUrl(to: LatLng): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${to.lat.toFixed(6)},${to.lng.toFixed(6)}`
}

export interface Landmark {
  id: string
  name: string
  category: LandmarkCategory
  lat: number
  lng: number
  distanceKm: number | null
  driveMinutes: number | null
  driveSource: DriveSource
  googlePlaceId: string | null
  isCustom: boolean
  isVisibleToClients: boolean
  sortOrder: number
}

/** What a manually added or edited place gets for distance and drive time, from the project's coordinates. */
export function tripFromProject(project: LatLng | null, place: LatLng, typed?: { driveMinutes?: number | null }) {
  if (!project) return { distanceKm: null as number | null, driveMinutes: typed?.driveMinutes ?? null, driveSource: 'manual' as DriveSource }
  const km = round2(haversineKm(project, place))
  if (typed?.driveMinutes != null) return { distanceKm: km, driveMinutes: typed.driveMinutes, driveSource: 'manual' as DriveSource }
  return { distanceKm: km, driveMinutes: estimateDriveMinutes(km), driveSource: 'estimate' as DriveSource }
}

/** The order the lists show: the admin's order, then nearest first, then name (stable for ties). */
export function sortLandmarks<T extends { sortOrder: number; distanceKm: number | null; name: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) =>
    a.sortOrder - b.sortOrder
    || (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity)
    || a.name.localeCompare(b.name))
}

/** Auto-fetch must not be pressable again straight away: each press costs money. */
export const FETCH_COOLDOWN_MINUTES = 10
export function fetchCooldownLeft(lastFetchedAt: string | null, now = new Date()): number {
  if (!lastFetchedAt) return 0
  const left = FETCH_COOLDOWN_MINUTES * 60_000 - (now.getTime() - new Date(lastFetchedAt).getTime())
  return left > 0 ? Math.ceil(left / 60_000) : 0
}
