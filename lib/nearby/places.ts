// lib/nearby/places.ts — the only code that calls a paid Maps API. It runs when an admin presses "Auto-fetch nearby" and
// nowhere else, and only when GOOGLE_MAPS_SERVER_KEY is set; without a key the panel works by hand and says so.
// Google Places API (New) finds the places; the Routes API (distance matrix) gives real drive time and distance. Results are
// stored in project_landmarks, so the public map never calls Google. `fetchImpl` is injectable so tests never hit the network.
import { type LatLng, type LandmarkCategory, estimateDriveMinutes, haversineKm, round2 } from './index'

export interface FoundPlace {
  googlePlaceId: string
  name: string
  category: LandmarkCategory
  lat: number
  lng: number
  distanceKm: number
  driveMinutes: number
  driveSource: 'google' | 'estimate'
}

/** Google place types per category, and how many of each to keep (the drawer is a short list). */
export const SEARCHES: readonly { category: LandmarkCategory; types: string[]; keep: number; radiusM: number }[] = [
  { category: 'hospital', types: ['hospital'], keep: 4, radiusM: 8000 },
  { category: 'school', types: ['school', 'primary_school', 'secondary_school'], keep: 4, radiusM: 5000 },
  { category: 'park', types: ['park'], keep: 3, radiusM: 5000 },
  { category: 'transit', types: ['transit_station', 'train_station', 'subway_station', 'bus_station', 'airport'], keep: 4, radiusM: 10000 },
  { category: 'shopping', types: ['shopping_mall', 'supermarket'], keep: 3, radiusM: 6000 },
]

export const mapsKeyConfigured = (): boolean => !!process.env.GOOGLE_MAPS_SERVER_KEY?.trim()

type Fetch = typeof fetch
export class PlacesError extends Error { constructor(message: string, readonly code: 'not_configured' | 'upstream') { super(message); this.name = 'PlacesError' } }

export async function fetchNearbyPlaces(project: LatLng, opts: { key?: string; fetchImpl?: Fetch } = {}): Promise<FoundPlace[]> {
  const key = (opts.key ?? process.env.GOOGLE_MAPS_SERVER_KEY ?? '').trim()
  if (!key) throw new PlacesError('Google Maps is not set up for this deployment. Add places by hand instead.', 'not_configured')
  const f = opts.fetchImpl ?? fetch

  const found = new Map<string, Omit<FoundPlace, 'driveMinutes' | 'driveSource' | 'distanceKm'>>()
  for (const s of SEARCHES) {
    const res = await f('https://places.googleapis.com/v1/places:searchNearby', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'places.id,places.displayName,places.location' },
      body: JSON.stringify({
        includedTypes: s.types, maxResultCount: s.keep, rankPreference: 'DISTANCE',
        locationRestriction: { circle: { center: { latitude: project.lat, longitude: project.lng }, radius: s.radiusM } },
      }),
    })
    if (!res.ok) throw new PlacesError(`Google Places refused the request (${res.status}).`, 'upstream')
    const body = (await res.json()) as { places?: { id?: string; displayName?: { text?: string }; location?: { latitude?: number; longitude?: number } }[] }
    for (const p of body.places ?? []) {
      const lat = p.location?.latitude, lng = p.location?.longitude, name = p.displayName?.text?.trim()
      if (!p.id || !name || typeof lat !== 'number' || typeof lng !== 'number') continue
      if (!found.has(p.id)) found.set(p.id, { googlePlaceId: p.id, name: name.slice(0, 120), category: s.category, lat, lng })
    }
  }
  const places = [...found.values()]
  if (!places.length) return []

  // Real drive time and distance in one request (one origin, up to ~20 destinations).
  const routes = new Map<number, { minutes: number; km: number }>()
  try {
    const res = await f('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'originIndex,destinationIndex,duration,distanceMeters,condition' },
      body: JSON.stringify({
        origins: [{ waypoint: { location: { latLng: { latitude: project.lat, longitude: project.lng } } } }],
        destinations: places.map((p) => ({ waypoint: { location: { latLng: { latitude: p.lat, longitude: p.lng } } } })),
        travelMode: 'DRIVE',
      }),
    })
    if (res.ok) {
      const rows = (await res.json()) as { destinationIndex?: number; duration?: string; distanceMeters?: number; condition?: string }[]
      for (const r of Array.isArray(rows) ? rows : []) {
        if (typeof r.destinationIndex !== 'number' || (r.condition && r.condition !== 'ROUTE_EXISTS')) continue
        const secs = Number.parseFloat(String(r.duration ?? '').replace('s', ''))
        if (Number.isFinite(secs) && typeof r.distanceMeters === 'number') routes.set(r.destinationIndex, { minutes: Math.max(1, Math.round(secs / 60)), km: round2(r.distanceMeters / 1000) })
      }
    }
  } catch { /* fall back to straight-line below */ }

  return places.map((p, i) => {
    const r = routes.get(i)
    const straight = round2(haversineKm(project, p))
    return r
      ? { ...p, distanceKm: r.km, driveMinutes: r.minutes, driveSource: 'google' as const }
      : { ...p, distanceKm: straight, driveMinutes: estimateDriveMinutes(straight), driveSource: 'estimate' as const }
  })
}
