// Nearby & Connectivity (Phase A): the pure rules (distance, trip text, directions link, filter chips, ordering, cooldown), the
// Google Places adapter with a stubbed fetch (never the network), the cache-only public path, and the role boundaries in source.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const N = jiti(path.join(root, 'lib/nearby/index.ts'))
const P = jiti(path.join(root, 'lib/nearby/places.ts'))
const perms = jiti(path.join(root, 'lib/auth/permissions.ts'))
const V = jiti(path.join(root, 'lib/validations/landmark.ts'))
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

const HYD = { lat: 17.385, lng: 78.4867 }

test('haversine: known distances, symmetry, zero', () => {
  assert.equal(N.haversineKm(HYD, HYD), 0)
  const d = N.haversineKm(HYD, { lat: 17.4399, lng: 78.4983 })
  assert.ok(d > 6 && d < 6.4, `Charminar to Secunderabad ≈ 6.2 km, got ${d}`)
  assert.equal(N.round2(N.haversineKm(HYD, { lat: 12.9716, lng: 77.5946 })), N.round2(N.haversineKm({ lat: 12.9716, lng: 77.5946 }, HYD)))
})

test('trip text: minutes and km, an estimate shows "~", sub-km is metres, long drives show hours', () => {
  assert.equal(N.formatTrip({ driveMinutes: 12, distanceKm: 4.3, source: 'google' }), '12 min · 4.3 km')
  assert.equal(N.formatTrip({ driveMinutes: 12, distanceKm: 4.3, source: 'estimate' }), '~12 min · 4.3 km')
  assert.equal(N.formatTrip({ driveMinutes: null, distanceKm: 0.85 }), '850 m')
  assert.equal(N.formatTrip({ driveMinutes: 95, distanceKm: 62 }), '1 h 35 min · 62 km')
  assert.equal(N.formatTrip({ driveMinutes: 60, distanceKm: 10 }), '1 h · 10 km')
  assert.equal(N.formatTrip({ driveMinutes: null, distanceKm: null }), '')
})

test('directions link is the documented Google Maps URL with the destination', () => {
  assert.equal(N.directionsUrl({ lat: 17.385, lng: 78.4867 }), 'https://www.google.com/maps/dir/?api=1&destination=17.385000,78.486700')
})

test('filter chips: Parks & Transit is one chip, landmarks show under All only, empty chips are hidden', () => {
  const items = [{ category: 'hospital' }, { category: 'park' }, { category: 'transit' }, { category: 'landmark' }]
  assert.equal(N.filterLandmarks(items, 'all').length, 4)
  assert.equal(N.filterLandmarks(items, 'park_transit').length, 2)
  assert.equal(N.filterLandmarks(items, 'hospital').length, 1)
  assert.equal(N.filterLandmarks(items, 'shopping').length, 0)
  assert.deepEqual(N.visibleChips(items).map((c) => c.id), ['all', 'hospital', 'park_transit'])
  assert.deepEqual(N.FILTER_CHIPS.map((c) => c.label), ['All', 'Hospitals', 'Schools', 'Parks & Transit', 'Shopping'])
})

test('ordering follows the admin order, then nearest, then name', () => {
  const out = N.sortLandmarks([
    { name: 'B', sortOrder: 1, distanceKm: 1 }, { name: 'A', sortOrder: 0, distanceKm: 9 },
    { name: 'D', sortOrder: 1, distanceKm: 1 }, { name: 'C', sortOrder: 1, distanceKm: null },
  ])
  assert.deepEqual(out.map((x) => x.name), ['A', 'B', 'D', 'C'])
})

test('manual places: distance from the project; typed drive time is kept; otherwise an estimate; no project coordinates is graceful', () => {
  const place = { lat: 17.4399, lng: 78.4983 }
  const est = N.tripFromProject(HYD, place)
  assert.equal(est.driveSource, 'estimate'); assert.ok(est.driveMinutes >= 1); assert.ok(est.distanceKm > 6)
  const typed = N.tripFromProject(HYD, place, { driveMinutes: 20 })
  assert.equal(typed.driveSource, 'manual'); assert.equal(typed.driveMinutes, 20)
  const none = N.tripFromProject(null, place)
  assert.equal(none.distanceKm, null); assert.equal(none.driveMinutes, null)
})

test('coordinates: valid, out of range, empty and null-island are rejected', () => {
  assert.equal(N.validLatLng({ lat: 17.3, lng: 78.4 }), true)
  assert.equal(N.validLatLng({ lat: 91, lng: 78 }), false)
  assert.equal(N.validLatLng({ lat: null, lng: 78 }), false)
  assert.equal(N.validLatLng({ lat: '', lng: '' }), false)
  assert.equal(N.validLatLng({ lat: 0, lng: 0 }), false)
})

test('Auto-fetch cooldown: blocks a second press within the window, releases after', () => {
  const now = new Date('2026-12-11T10:00:00Z')
  assert.equal(N.fetchCooldownLeft(null, now), 0)
  assert.equal(N.fetchCooldownLeft('2026-12-11T09:55:00Z', now), 5)
  assert.equal(N.fetchCooldownLeft('2026-12-11T09:49:00Z', now), 0)
})

test('validation: names, categories, ranges and "nothing to change"', () => {
  assert.ok(V.LandmarkCreateSchema.safeParse({ name: 'City Hospital', category: 'hospital', lat: 17.4, lng: 78.5 }).success)
  assert.ok(!V.LandmarkCreateSchema.safeParse({ name: ' ', category: 'hospital', lat: 17.4, lng: 78.5 }).success)
  assert.ok(!V.LandmarkCreateSchema.safeParse({ name: 'X', category: 'casino', lat: 17.4, lng: 78.5 }).success)
  assert.ok(!V.LandmarkCreateSchema.safeParse({ name: 'X', category: 'park', lat: 99, lng: 78.5 }).success)
  assert.ok(!V.LandmarkPatchSchema.safeParse({}).success)
  assert.ok(V.LandmarkPatchSchema.safeParse({ isVisibleToClients: false }).success)
  assert.ok(!V.LandmarkReorderSchema.safeParse({ ids: ['not-a-uuid'] }).success)
})

test('roles: only owners and admins manage places', () => {
  for (const r of ['owner', 'admin']) assert.equal(perms.canManageLandmarks(r), true, r)
  for (const r of ['manager', 'team_lead', 'sales_exec', 'post_sales', 'readonly', null, undefined]) assert.equal(perms.canManageLandmarks(r), false, String(r))
})

// ── Places adapter (stubbed fetch) ──────────────────────────────────────────
const stubFetch = (log, { routesOk = true } = {}) => async (url, init) => {
  log.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) })
  if (String(url).includes('searchNearby')) {
    const types = JSON.parse(init.body).includedTypes
    const id = `pl_${types[0]}`
    return new Response(JSON.stringify({ places: [{ id, displayName: { text: `${types[0]} one` }, location: { latitude: 17.4 + types.length / 100, longitude: 78.5 } }, { id: 'dup', displayName: { text: 'Shared place' }, location: { latitude: 17.41, longitude: 78.51 } }, { displayName: { text: 'no id' } }] }), { status: 200 })
  }
  if (!routesOk) return new Response('nope', { status: 500 })
  const dests = JSON.parse(init.body).destinations.length
  return new Response(JSON.stringify(Array.from({ length: dests }, (_, i) => ({ originIndex: 0, destinationIndex: i, duration: `${(i + 1) * 300}s`, distanceMeters: (i + 1) * 2000, condition: 'ROUTE_EXISTS' }))), { status: 200 })
}

test('places adapter: no key means a clear not_configured error and zero network calls', async () => {
  const log = []
  const saved = process.env.GOOGLE_MAPS_SERVER_KEY; delete process.env.GOOGLE_MAPS_SERVER_KEY
  try {
    assert.equal(P.mapsKeyConfigured(), false)
    await assert.rejects(() => P.fetchNearbyPlaces(HYD, { fetchImpl: stubFetch(log) }), (e) => e.code === 'not_configured')
    assert.equal(log.length, 0)
  } finally { if (saved !== undefined) process.env.GOOGLE_MAPS_SERVER_KEY = saved }
})

test('places adapter: searches each category once, de-duplicates places, sends the key as a header (never in the URL), uses Google route times', async () => {
  const log = []
  const out = await P.fetchNearbyPlaces(HYD, { key: 'test-key', fetchImpl: stubFetch(log) })
  const searches = log.filter((l) => l.url.includes('searchNearby')), routes = log.filter((l) => l.url.includes('computeRouteMatrix'))
  assert.equal(searches.length, P.SEARCHES.length); assert.equal(routes.length, 1)
  for (const l of log) { assert.equal(l.headers['X-Goog-Api-Key'], 'test-key'); assert.ok(!l.url.includes('test-key')) }
  assert.equal(out.filter((p) => p.googlePlaceId === 'dup').length, 1, 'one row per Google place')
  assert.ok(out.every((p) => p.driveSource === 'google' && p.driveMinutes >= 1 && p.distanceKm > 0))
  assert.ok(out.every((p) => p.googlePlaceId && p.name))
  assert.deepEqual([...new Set(out.map((p) => p.category))].sort(), ['hospital', 'park', 'school', 'shopping', 'transit'].sort())
})

test('places adapter: if the route lookup fails, straight-line distance and an estimated drive time are used', async () => {
  const out = await P.fetchNearbyPlaces(HYD, { key: 'k', fetchImpl: stubFetch([], { routesOk: false }) })
  assert.ok(out.length > 0 && out.every((p) => p.driveSource === 'estimate' && p.driveMinutes >= 1 && p.distanceKm > 0))
})

test('places adapter: a refused search is reported as an upstream error', async () => {
  await assert.rejects(() => P.fetchNearbyPlaces(HYD, { key: 'k', fetchImpl: async () => new Response('denied', { status: 403 }) }), (e) => e.code === 'upstream')
})

// ── Wiring, checked in source ───────────────────────────────────────────────
test('write routes are owner/admin only; the list route is open to project members; fetch is the only Maps caller', () => {
  for (const f of ['route.ts', '[landmarkId]/route.ts', 'reorder/route.ts', 'fetch/route.ts']) {
    const src = read(`app/api/projects/[projectId]/landmarks/${f}`)
    const writes = (src.match(/authorizeProjectAccess\(projectId(, \['owner', 'admin'\])?\)/g) ?? [])
    assert.ok(writes.length > 0, f)
    if (f === 'route.ts') { assert.ok(/export async function GET[\s\S]*?authorizeProjectAccess\(projectId\)/.test(src)); assert.ok(/export async function POST[\s\S]*?authorizeProjectAccess\(projectId, \['owner', 'admin'\]\)/.test(src)) }
    else assert.ok(!/authorizeProjectAccess\(projectId\)/.test(src), `${f} must require owner/admin`)
  }
  const callers = []
  const walk = (d) => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) { if (!['node_modules', '.next', '.git'].includes(e.name)) walk(p) } else if (/\.(ts|tsx)$/.test(e.name) && /places\.googleapis\.com|routes\.googleapis\.com/.test(read(p))) callers.push(p) } }
  for (const d of ['app', 'lib', 'components']) walk(d)
  assert.deepEqual(callers, ['lib/nearby/places.ts'])
})

test('the public map reads the cache only, shows visible places, and never ships internal fields', () => {
  const dal = read('lib/dal/landmarks.ts')
  assert.match(dal, /eq\('is_visible_to_clients', true\)/)
  const pub = dal.slice(dal.indexOf('export async function publicLandmarks'), dal.indexOf('/** For the shared map page'))
  assert.ok(!/google_place_id|googlePlaceId|isCustom|org_id:/.test(pub.replace(/\.eq\('org_id', orgId\)/, '')), 'no internal fields in the public shape')
  const page = read('app/m/[token]/page.tsx')
  assert.match(page, /publicLandmarksFor\(map\)/); assert.match(page, /NearbyDrawer/)
  assert.ok(!/places\.googleapis|fetchNearbyPlaces/.test(page))
})

test('every landmark query is scoped by organisation and project', () => {
  const dal = read('lib/dal/landmarks.ts')
  const queries = dal.split(".from('project_landmarks')").slice(1)
  assert.ok(queries.length >= 8)
  for (const q of queries) {
    const head = q.slice(0, 420)
    if (/^\s*\.insert\(/.test(head)) assert.match(head, /org_id: orgId/); else assert.match(head, /\.eq\('org_id', orgId\)/)
  }
})

test('the drawer is on demand (a floating button + sheet), never covers the plots, and is hidden in embeds', () => {
  const d = read('components/nearby/NearbyDrawer.tsx')
  assert.match(d, /SheetTrigger/); assert.match(d, /Directions to Project/); assert.match(d, /aria-pressed/)
  assert.match(read('app/m/[token]/page.tsx'), /!embed && <NearbyDrawer/)
})

test('the migration is server-only: RLS on, no client privileges, service role granted, org/project guard and a cap', () => {
  const m = read('supabase/migrations/20260149_project_landmarks.sql')
  assert.match(m, /ENABLE ROW LEVEL SECURITY/); assert.match(m, /REVOKE ALL ON public\.project_landmarks FROM PUBLIC, anon, authenticated/)
  assert.match(m, /GRANT SELECT, INSERT, UPDATE, DELETE ON public\.project_landmarks TO service_role/)
  assert.match(m, /geofence_radius_m\s+INTEGER NOT NULL DEFAULT 300/); assert.match(m, /at most 60/)
  assert.ok(!/DROP TABLE|DROP COLUMN/i.test(m), 'additive only')
})
