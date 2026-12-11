// tests/db-integration/p92-project-landmarks.test.mjs — Nearby & Connectivity (migration 20260149) against a real database:
// the table is server-only (no client role can read or write it), a place can only belong to a project of its own workspace,
// it never moves, there is a cap, one row per Google place, the data layer is scoped by organisation (another workspace can't
// read, edit, reorder or delete), buyers' reads return visible places only, and Auto-fetch (stubbed Google) adds places once,
// refreshes them without undoing an admin's hide or rename, and never touches hand-added places.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) { console.error('FATAL: Supabase env required.'); process.exit(1) }
const RUN = crypto.randomBytes(4).toString('hex')
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); console.error(e); throw e } }

async function main() {
  if (!globalThis.WebSocket) globalThis.WebSocket = class UnusedRealtimeTransport {}
  const jiti = createJiti(import.meta.url, { alias: { '@': root } })
  const L = await jiti.import(path.join(root, 'lib/dal/landmarks.ts'))
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (sql, args) => (await c.query(sql, args)).rows[0]
  console.log('P92 — PROJECT LANDMARKS (server-only, tenant-scoped, cached nearby places)')

  const mkOrg = async (tag) => (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Near ${tag} ${RUN}`, `p92${tag}-${RUN}`])).id
  const mkProject = async (org, slug, lat, lng) => (await one(`INSERT INTO public.projects (org_id, name, slug, category, latitude, longitude) VALUES ($1,$2,$3,'plotted_developments',$4,$5) RETURNING id`, [org, slug, `${slug}-${RUN}`, lat, lng])).id
  const profile = async (label) => {
    const id = crypto.randomUUID()
    await c.query(`INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud)
      VALUES ($1, '00000000-0000-0000-0000-000000000000', $2, 'x', now(), '{"provider":"email"}', '{}', now(), now(), 'authenticated', 'authenticated')`, [id, `p92-${label}-${RUN}@repx.test`])
    const p = await one('SELECT id FROM public.profiles WHERE auth_user_id = $1', [id])
    return p ? p.id : (await one('INSERT INTO public.profiles (auth_user_id, full_name) VALUES ($1, $2) RETURNING id', [id, label])).id
  }
  const A = await mkOrg('a'), B = await mkOrg('b')
  const pa = await mkProject(A, 'green', 17.385, 78.4867), pb = await mkProject(B, 'blue', 12.9716, 77.5946), pNoGeo = await mkProject(A, 'nogeo', null, null)
  const admin = await profile('admin')
  const ins = (org, project, extra = '') => c.query(`INSERT INTO public.project_landmarks (org_id, project_id, name, category, lat, lng${extra ? ', ' + extra.split('|')[0] : ''}) VALUES ($1,$2,'X','hospital',17.4,78.5${extra ? ', ' + extra.split('|')[1] : ''})`, [org, project])

  try {
    await test('the project defaults: geofence radius 300 m, bounded 25–5000', async () => {
      assert.equal((await one('SELECT geofence_radius_m FROM public.projects WHERE id=$1', [pa])).geofence_radius_m, 300)
      await assert.rejects(() => c.query('UPDATE public.projects SET geofence_radius_m = 10 WHERE id=$1', [pa]), /check constraint/)
      await assert.rejects(() => c.query('UPDATE public.projects SET geofence_radius_m = 6000 WHERE id=$1', [pa]), /check constraint/)
    })

    await test('no client role can read or write project_landmarks (server-only)', async () => {
      await ins(A, pa)
      for (const role of ['anon', 'authenticated']) {
        for (const sql of ['SELECT * FROM public.project_landmarks', `INSERT INTO public.project_landmarks (org_id, project_id, name, category, lat, lng) VALUES ('${A}','${pa}','Y','park',1,1)`, 'DELETE FROM public.project_landmarks']) {
          await c.query('BEGIN'); await c.query(`SET LOCAL ROLE ${role}`)
          await assert.rejects(() => c.query(sql), /permission denied/, `${role}: ${sql.slice(0, 30)}`)
          await c.query('ROLLBACK')
        }
      }
      await c.query('DELETE FROM public.project_landmarks WHERE project_id=$1', [pa])
    })

    await test('constraints: category, coordinates, name, distance, drive time and source are checked', async () => {
      const bad = (cols, vals, re) => assert.rejects(() => c.query(`INSERT INTO public.project_landmarks (org_id, project_id, ${cols}) VALUES ($1,$2,${vals})`, [A, pa]), re)
      await bad('name, category, lat, lng', `'Z','casino',1,1`, /check constraint/)
      await bad('name, category, lat, lng', `'Z','park',95,1`, /check constraint/)
      await bad('name, category, lat, lng', `'Z','park',1,190`, /check constraint/)
      await bad('name, category, lat, lng', `'   ','park',1,1`, /check constraint/)
      await bad('name, category, lat, lng, distance_km', `'Z','park',1,1,-3`, /check constraint/)
      await bad('name, category, lat, lng, drive_minutes', `'Z','park',1,1,5000`, /check constraint/)
      await bad('name, category, lat, lng, drive_source', `'Z','park',1,1,'guess'`, /check constraint/)
    })

    await test('a place can only belong to a project of its own workspace, and never moves', async () => {
      await assert.rejects(() => ins(B, pa), /not in this workspace/)
      await assert.rejects(() => ins(A, pb), /not in this workspace/)
      await ins(A, pa)
      await assert.rejects(() => c.query('UPDATE public.project_landmarks SET project_id=$1 WHERE project_id=$2', [pNoGeo, pa]), /cannot move/)
      await assert.rejects(() => c.query('UPDATE public.project_landmarks SET org_id=$1 WHERE project_id=$2', [B, pa]), /cannot move/)
      await c.query('DELETE FROM public.project_landmarks WHERE project_id=$1', [pa])
    })

    await test('one row per Google place per project; hand-added places (no place id) can repeat; at most 60 per project', async () => {
      await ins(A, pa, `google_place_id|'pl1'`)
      await assert.rejects(() => ins(A, pa, `google_place_id|'pl1'`), /duplicate key|unique/)
      await ins(B, pb, `google_place_id|'pl1'`) // another project may reuse the same Google id
      await ins(A, pa); await ins(A, pa)
      await c.query('DELETE FROM public.project_landmarks WHERE project_id=$1', [pa])
      for (let i = 0; i < 60; i++) await ins(A, pNoGeo)
      await assert.rejects(() => ins(A, pNoGeo), /at most 60/)
      await c.query('DELETE FROM public.project_landmarks WHERE project_id IN ($1,$2)', [pNoGeo, pb])
    })

    await test('deleting a project removes its places', async () => {
      const tmp = await mkProject(A, 'tmp', 10, 10)
      await ins(A, tmp)
      await c.query('DELETE FROM public.projects WHERE id=$1', [tmp])
      assert.equal((await one('SELECT count(*)::int AS n FROM public.project_landmarks WHERE project_id=$1', [tmp])).n, 0)
    })

    await test('data layer: add computes distance from the project; typed drive time is kept; no project location still saves', async () => {
      const r = await L.addLandmark(A, pa, admin, { name: 'City Hospital', category: 'hospital', lat: 17.4399, lng: 78.4983 })
      assert.ok(r.ok); assert.equal(r.landmark.isCustom, true); assert.equal(r.landmark.driveSource, 'estimate')
      assert.ok(r.landmark.distanceKm > 6 && r.landmark.distanceKm < 6.5); assert.ok(r.landmark.driveMinutes >= 1)
      const t = await L.addLandmark(A, pa, admin, { name: 'Metro', category: 'transit', lat: 17.40, lng: 78.49, driveMinutes: 14 })
      assert.equal(t.landmark.driveMinutes, 14); assert.equal(t.landmark.driveSource, 'manual')
      const n = await L.addLandmark(A, pNoGeo, admin, { name: 'Mall', category: 'shopping', lat: 17.5, lng: 78.5 })
      assert.ok(n.ok); assert.equal(n.landmark.distanceKm, null); assert.equal(n.landmark.driveMinutes, null)
      assert.equal((await L.addLandmark(B, pa, admin, { name: 'Wrong org', category: 'park', lat: 1, lng: 1 })).ok, false, 'a project of another workspace is not found')
    })

    await test('data layer: edit moves the pin and recomputes; hide, rename and reorder persist; order is respected', async () => {
      const [h, m] = await L.listLandmarks(A, pa)
      const moved = await L.updateLandmark(A, pa, h.id, { lat: 17.45, lng: 78.5 })
      assert.ok(moved.ok); assert.notEqual(moved.landmark.distanceKm, h.distanceKm)
      assert.equal((await L.updateLandmark(A, pa, m.id, { isVisibleToClients: false, name: 'Metro Station' })).landmark.isVisibleToClients, false)
      assert.equal(await L.reorderLandmarks(A, pa, [m.id, h.id]), true)
      assert.deepEqual((await L.listLandmarks(A, pa)).map((x) => x.id), [m.id, h.id])
      assert.equal(await L.reorderLandmarks(A, pa, [m.id, crypto.randomUUID()]), false, 'unknown id refused')
      assert.equal(await L.reorderLandmarks(A, pa, [m.id, m.id]), false, 'duplicate id refused')
    })

    await test('buyers see visible places only, with no internal fields', async () => {
      const pub = await L.publicLandmarks(A, pa)
      assert.deepEqual(pub.map((p) => p.name), ['City Hospital'])
      assert.deepEqual(Object.keys(pub[0]).sort(), ['category', 'distanceKm', 'driveMinutes', 'driveSource', 'id', 'lat', 'lng', 'name'])
      assert.deepEqual(await L.publicLandmarks(B, pa), [], 'another workspace sees nothing for this project')
    })

    await test('cross-tenant: another workspace cannot list, edit, reorder or delete this project’s places', async () => {
      const [first] = await L.listLandmarks(A, pa)
      assert.deepEqual(await L.listLandmarks(B, pa), [])
      assert.equal((await L.updateLandmark(B, pa, first.id, { name: 'Hijacked' })).ok, false)
      assert.equal(await L.deleteLandmark(B, pa, first.id), false)
      assert.equal(await L.reorderLandmarks(B, pa, [first.id]), false)
      assert.notEqual((await L.listLandmarks(A, pa)).find((x) => x.id === first.id).name, 'Hijacked')
      assert.equal(await L.projectGeo(B, pa), null)
    })

    await test('Auto-fetch (stubbed Google): adds places, a second run refreshes without duplicating or undoing an admin’s hide and rename, hand-added places untouched', async () => {
      process.env.GOOGLE_MAPS_SERVER_KEY = 'test-key'
      const stub = async (url, init) => {
        if (String(url).includes('searchNearby')) {
          const t = JSON.parse(init.body).includedTypes[0]
          return new Response(JSON.stringify({ places: [{ id: `g_${t}`, displayName: { text: `Google ${t}` }, location: { latitude: 17.39, longitude: 78.49 } }] }), { status: 200 })
        }
        const n = JSON.parse(init.body).destinations.length
        return new Response(JSON.stringify(Array.from({ length: n }, (_, i) => ({ originIndex: 0, destinationIndex: i, duration: `${600 + i * 60}s`, distanceMeters: 3000 + i * 500, condition: 'ROUTE_EXISTS' }))), { status: 200 })
      }
      const before = (await L.listLandmarks(A, pa)).length
      const point = (await L.projectGeo(A, pa)).point
      const r1 = await L.applyFetchedPlaces(A, pa, admin, point, stub)
      assert.equal(r1.added, 5); assert.equal(r1.updated, 0)
      const after = await L.listLandmarks(A, pa)
      assert.equal(after.length, before + 5)
      const g = after.find((x) => x.googlePlaceId === 'g_hospital')
      assert.equal(g.driveSource, 'google'); assert.equal(g.isCustom, false); assert.ok(g.driveMinutes >= 10)
      await L.updateLandmark(A, pa, g.id, { name: 'Our hospital', isVisibleToClients: false })
      const r2 = await L.applyFetchedPlaces(A, pa, admin, point, stub)
      assert.equal(r2.added, 0); assert.equal(r2.updated, 5)
      const again = await L.listLandmarks(A, pa)
      assert.equal(again.length, before + 5, 'no duplicates')
      const g2 = again.find((x) => x.googlePlaceId === 'g_hospital')
      assert.equal(g2.name, 'Our hospital'); assert.equal(g2.isVisibleToClients, false)
      assert.ok(again.filter((x) => x.isCustom).length >= 2, 'hand-added places stay')
      assert.ok((await L.projectGeo(A, pa)).fetchedAt, 'the cooldown is stamped')
      delete process.env.GOOGLE_MAPS_SERVER_KEY
    })

    await test('without a key, Auto-fetch fails cleanly and nothing is written or stamped', async () => {
      delete process.env.GOOGLE_MAPS_SERVER_KEY
      const before = (await L.listLandmarks(A, pNoGeo)).length
      await assert.rejects(() => L.applyFetchedPlaces(A, pNoGeo, admin, { lat: 1, lng: 1 }, async () => { throw new Error('network must not be called') }), (e) => e.code === 'not_configured')
      assert.equal((await L.listLandmarks(A, pNoGeo)).length, before)
      assert.equal((await L.projectGeo(A, pNoGeo)).fetchedAt, null)
    })
  } finally {
    await c.query('DELETE FROM public.organisations WHERE slug LIKE $1', [`p92%-${RUN}`]).catch(() => {})
    await c.query('DELETE FROM auth.users WHERE email LIKE $1', [`p92-%-${RUN}@repx.test`]).catch(() => {})
    await c.end()
  }
  console.log(`\nP92 passed: ${passed}`)
}
main().catch((e) => { console.error(e); process.exit(1) })
