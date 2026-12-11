// lib/dal/landmarks.ts — Nearby & Connectivity data (project_landmarks, migration 20260149). Every query is scoped by
// organisation and project. The team panel reads everything; the public shared plot map reads only the places an admin left
// visible, from this cache — it never calls a Maps API.
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/lib/supabase/server'
import { type Landmark, type LatLng, type DriveSource, type LandmarkCategory, isLandmarkCategory, sortLandmarks, validLatLng, tripFromProject } from '@/lib/nearby'
import { fetchNearbyPlaces } from '@/lib/nearby/places'

// project_landmarks is newer than the generated table types, so this file reads it through an untyped client (as lib/rio does).
const service = () => createServiceClient() as unknown as SupabaseClient

const COLS = 'id, name, category, lat, lng, distance_km, drive_minutes, drive_source, google_place_id, is_custom, is_visible_to_clients, sort_order'

interface Row { id: string; name: string; category: string; lat: number; lng: number; distance_km: number | string | null; drive_minutes: number | null; drive_source: string; google_place_id: string | null; is_custom: boolean; is_visible_to_clients: boolean; sort_order: number }

export const toLandmark = (r: Row): Landmark => ({
  id: r.id, name: r.name, category: (isLandmarkCategory(r.category) ? r.category : 'landmark') as LandmarkCategory, lat: Number(r.lat), lng: Number(r.lng),
  distanceKm: r.distance_km == null ? null : Number(r.distance_km), driveMinutes: r.drive_minutes, driveSource: r.drive_source as DriveSource,
  googlePlaceId: r.google_place_id, isCustom: r.is_custom, isVisibleToClients: r.is_visible_to_clients, sortOrder: r.sort_order,
})

export interface ProjectGeo { point: LatLng | null; geofenceRadiusM: number; fetchedAt: string | null }

export async function projectGeo(orgId: string, projectId: string): Promise<ProjectGeo | null> {
  const { data } = await service().from('projects').select('latitude, longitude, geofence_radius_m, landmarks_fetched_at').eq('org_id', orgId).eq('id', projectId).maybeSingle()
  if (!data) return null
  const point = { lat: data.latitude as number | null, lng: data.longitude as number | null }
  return { point: validLatLng(point) ? { lat: Number(point.lat), lng: Number(point.lng) } : null, geofenceRadiusM: (data.geofence_radius_m as number) ?? 300, fetchedAt: (data.landmarks_fetched_at as string | null) ?? null }
}

/** Everything, for the team panel. */
export async function listLandmarks(orgId: string, projectId: string): Promise<Landmark[]> {
  const { data } = await service().from('project_landmarks').select(COLS).eq('org_id', orgId).eq('project_id', projectId)
  return sortLandmarks(((data ?? []) as Row[]).map(toLandmark))
}

/** What buyers see: visible places only, no internal fields (no ids of Google places, no flags). */
export interface PublicLandmark { id: string; name: string; category: LandmarkCategory; lat: number; lng: number; distanceKm: number | null; driveMinutes: number | null; driveSource: DriveSource }
export async function publicLandmarks(orgId: string, projectId: string): Promise<PublicLandmark[]> {
  const { data } = await service().from('project_landmarks').select(COLS).eq('org_id', orgId).eq('project_id', projectId).eq('is_visible_to_clients', true)
  return sortLandmarks(((data ?? []) as Row[]).map(toLandmark)).map((l) => ({ id: l.id, name: l.name, category: l.category, lat: l.lat, lng: l.lng, distanceKm: l.distanceKm, driveMinutes: l.driveMinutes, driveSource: l.driveSource }))
}

/** For the shared map page: takes the opened map so the page itself never handles the workspace id. */
export const publicLandmarksFor = (map: { orgId: string; projectId: string }) => publicLandmarks(map.orgId, map.projectId)

export interface LandmarkInput { name: string; category: LandmarkCategory; lat: number; lng: number; driveMinutes?: number | null; isVisibleToClients?: boolean }

export async function addLandmark(orgId: string, projectId: string, profileId: string, input: LandmarkInput): Promise<{ ok: true; landmark: Landmark } | { ok: false; error: string }> {
  const geo = await projectGeo(orgId, projectId)
  if (!geo) return { ok: false, error: 'Project not found.' }
  const trip = tripFromProject(geo.point, input, { driveMinutes: input.driveMinutes })
  const db = service()
  const { data: last } = await db.from('project_landmarks').select('sort_order').eq('org_id', orgId).eq('project_id', projectId).order('sort_order', { ascending: false }).limit(1).maybeSingle()
  const { data, error } = await db.from('project_landmarks').insert({
    org_id: orgId, project_id: projectId, name: input.name.trim(), category: input.category, lat: input.lat, lng: input.lng,
    distance_km: trip.distanceKm, drive_minutes: trip.driveMinutes, drive_source: trip.driveSource, is_custom: true,
    is_visible_to_clients: input.isVisibleToClients ?? true, sort_order: ((last?.sort_order as number | undefined) ?? -1) + 1, created_by: profileId,
  }).select(COLS).single()
  if (error || !data) return { ok: false, error: /at most 60/.test(error?.message ?? '') ? 'A project can list at most 60 places.' : 'Could not save the place.' }
  return { ok: true, landmark: toLandmark(data as Row) }
}

export interface LandmarkPatch { name?: string; category?: LandmarkCategory; lat?: number; lng?: number; driveMinutes?: number | null; isVisibleToClients?: boolean }

export async function updateLandmark(orgId: string, projectId: string, id: string, patch: LandmarkPatch): Promise<{ ok: true; landmark: Landmark } | { ok: false; error: string; status: number }> {
  const db = service()
  const { data: cur } = await db.from('project_landmarks').select(COLS).eq('org_id', orgId).eq('project_id', projectId).eq('id', id).maybeSingle()
  if (!cur) return { ok: false, error: 'Place not found.', status: 404 }
  const c = toLandmark(cur as Row)
  const set: Record<string, unknown> = {}
  if (patch.name !== undefined) set.name = patch.name.trim()
  if (patch.category !== undefined) set.category = patch.category
  if (patch.isVisibleToClients !== undefined) set.is_visible_to_clients = patch.isVisibleToClients
  const moved = (patch.lat !== undefined && patch.lat !== c.lat) || (patch.lng !== undefined && patch.lng !== c.lng)
  if (moved || patch.driveMinutes !== undefined) {
    const place = { lat: patch.lat ?? c.lat, lng: patch.lng ?? c.lng }
    const geo = await projectGeo(orgId, projectId)
    // Moving the pin recomputes distance; a typed drive time is kept as typed, otherwise it is re-estimated.
    const trip = tripFromProject(geo?.point ?? null, place, { driveMinutes: patch.driveMinutes !== undefined ? patch.driveMinutes : (moved ? null : c.driveMinutes) })
    Object.assign(set, { lat: place.lat, lng: place.lng, distance_km: trip.distanceKm, drive_minutes: trip.driveMinutes, drive_source: trip.driveSource })
  }
  if (!Object.keys(set).length) return { ok: true, landmark: c }
  const { data, error } = await db.from('project_landmarks').update(set).eq('org_id', orgId).eq('project_id', projectId).eq('id', id).select(COLS).single()
  if (error || !data) return { ok: false, error: 'Could not save the place.', status: 400 }
  return { ok: true, landmark: toLandmark(data as Row) }
}

export async function deleteLandmark(orgId: string, projectId: string, id: string): Promise<boolean> {
  const { data } = await service().from('project_landmarks').delete().eq('org_id', orgId).eq('project_id', projectId).eq('id', id).select('id')
  return (data?.length ?? 0) > 0
}

/** Saves a new order: ids not listed keep their place after the listed ones. Returns false if an id is not this project's. */
export async function reorderLandmarks(orgId: string, projectId: string, orderedIds: string[]): Promise<boolean> {
  const db = service()
  const { data } = await db.from('project_landmarks').select('id').eq('org_id', orgId).eq('project_id', projectId)
  const known = new Set((data ?? []).map((r) => r.id as string))
  if (new Set(orderedIds).size !== orderedIds.length || orderedIds.some((i) => !known.has(i))) return false
  await Promise.all(orderedIds.map((id, i) => db.from('project_landmarks').update({ sort_order: i }).eq('org_id', orgId).eq('project_id', projectId).eq('id', id)))
  const rest = [...known].filter((i) => !orderedIds.includes(i))
  await Promise.all(rest.map((id, i) => db.from('project_landmarks').update({ sort_order: orderedIds.length + i }).eq('org_id', orgId).eq('project_id', projectId).eq('id', id)))
  return true
}

/** Auto-fetch: new places are added; places already fetched (same Google id) get fresh distance and drive time only, so an
 *  admin's hide, rename and order stay. Hand-added places are never touched. Stamps the cooldown. */
export async function applyFetchedPlaces(orgId: string, projectId: string, profileId: string, point: LatLng, fetchImpl?: typeof fetch): Promise<{ added: number; updated: number }> {
  const places = await fetchNearbyPlaces(point, { fetchImpl })
  const db = service()
  const { data: existing } = await db.from('project_landmarks').select('id, google_place_id, sort_order').eq('org_id', orgId).eq('project_id', projectId)
  const byPlace = new Map((existing ?? []).filter((r) => r.google_place_id).map((r) => [r.google_place_id as string, r.id as string]))
  let next = Math.max(-1, ...((existing ?? []).map((r) => r.sort_order as number))) + 1
  let added = 0, updated = 0
  for (const p of places) {
    const id = byPlace.get(p.googlePlaceId)
    if (id) {
      await db.from('project_landmarks').update({ distance_km: p.distanceKm, drive_minutes: p.driveMinutes, drive_source: p.driveSource }).eq('org_id', orgId).eq('project_id', projectId).eq('id', id)
      updated++
    } else {
      const { error } = await db.from('project_landmarks').insert({
        org_id: orgId, project_id: projectId, name: p.name, category: p.category, lat: p.lat, lng: p.lng, distance_km: p.distanceKm, drive_minutes: p.driveMinutes,
        drive_source: p.driveSource, google_place_id: p.googlePlaceId, is_custom: false, is_visible_to_clients: true, sort_order: next++, created_by: profileId,
      })
      if (!error) added++
    }
  }
  await db.from('projects').update({ landmarks_fetched_at: new Date().toISOString() }).eq('org_id', orgId).eq('id', projectId)
  return { added, updated }
}
