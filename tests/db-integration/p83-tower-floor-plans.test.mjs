// tests/db-integration/p83-tower-floor-plans.test.mjs — PR 2c mandatory regression, against a real database (migration
// 20260140): staff mark a draft as a tower's typical floor plan bound to floors 2..14; the database refuses a bad range,
// a missing tower, a masterplan with a tower, and any change once the version is in review or live; the customer's
// approved map goes live and the Tower view's data layer reads it (listFloorPlans) beside the tower's units, so each
// floor in the range shows its own live statuses by stack position. Cross-workspace ids fail.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
import sharp from 'sharp'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) { console.error('FATAL: Supabase env required.'); process.exit(1) }
const RUN = crypto.randomBytes(4).toString('hex')
process.env.EMAIL_PROVIDER = 'mock' // e-mails are queued and "sent" to the mock provider, never to a real inbox
process.env.NEXT_PUBLIC_APP_URL ||= 'http://localhost:3000'
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); console.error(e); throw e } }

const g = (...pairs) => pairs.map(([c, v]) => `${c}\n${v}`).join('\n')
const lw = (pts) => g([0, 'LWPOLYLINE'], [8, 'PLOTS'], [90, pts.length], [70, 1]) + '\n' + pts.map(([x, y]) => g([10, x], [20, y])).join('\n')
const text = (x, y, s) => g([0, 'TEXT'], [8, 'NUMBERS'], [10, x], [20, y], [40, 2], [1, s])
const rect = (x, y) => [[x, y], [x + 20, y], [x + 20, y + 30], [x, y + 30]]
const DXF = new TextEncoder().encode([g([0, 'SECTION'], [2, 'ENTITIES']),
  lw([[0, 0], [130, 0], [130, 60], [0, 60]]),
  lw(rect(10, 10)), text(18, 24, 'R1'), lw(rect(40, 10)), text(48, 24, 'R2'), lw(rect(70, 10)), text(78, 24, 'R3'),
  g([0, 'ENDSEC'], [0, 'EOF'])].join('\n') + '\n')
const sq = (x, y, s = 0.08) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]]

async function main() {
  if (!globalThis.WebSocket) globalThis.WebSocket = class UnusedRealtimeTransport {}
  const jiti = createJiti(import.meta.url, { alias: { '@': root } })
  const { createServiceClient } = await jiti.import(path.join(root, 'lib/supabase/server.ts'))
  const M = await jiti.import(path.join(root, 'lib/plots/map-requests.ts'))
  const K = await jiti.import(path.join(root, 'lib/plots/map-tickets.ts'))
  const L = await jiti.import(path.join(root, 'lib/plots/live-links.ts'))
  const ST = await jiti.import(path.join(root, 'lib/plots/studio-server.ts'))
  const { PLOT_MAP_BUCKET } = await jiti.import(path.join(root, 'lib/plots/files.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (sql, args) => (await c.query(sql, args)).rows[0]
  const count = async (sql, args) => Number((await one(sql, args)).n)
  console.log('P83 — TOWER FLOOR PLANS (view type, tower, floor range, live overlay)')

  const org = async (tag) => (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Tower ${tag} ${RUN}`, `p83${tag}-${RUN}`])).id
  const orgA = await org('a'), orgB = await org('b')
  const authIds = []
  const person = async (label, orgId, role) => {
    const { data: au, error } = await sdb.auth.admin.createUser({ email: `p83-${label.replace(/\W/g, '')}-${RUN}@repx-mail-check.com`, password: `Pw-${RUN}-Xy9!long`, email_confirm: true, user_metadata: { full_name: label } })
    if (error) throw error
    const id = au.user.id; authIds.push(id)
    const p = await one('SELECT id FROM public.profiles WHERE auth_user_id = $1', [id]) ?? await one('INSERT INTO public.profiles (auth_user_id, full_name) VALUES ($1, $2) RETURNING id', [id, label])
    if (orgId) await c.query(`INSERT INTO public.org_members (org_id, profile_id, role, status) VALUES ($1, $2, $3, 'active')`, [orgId, p.id, role])
    return { profile: p.id, auth: id }
  }
  const owner = await person('Owner A', orgA, 'owner')
  const manager = await person('Manager A', orgA, 'manager')
  await person('Owner B', orgB, 'owner')
  const staff = await person('Staff', null, null)
  const project = async (o, slug) => {
    const id = (await one(`INSERT INTO public.projects (org_id, name, slug, category) VALUES ($1,$2,$3,'plotted_developments') RETURNING id`, [o, `Vista ${slug}`, `${slug}-${RUN}`])).id
    await c.query(`INSERT INTO public.project_addons (org_id, project_id, addon, status) VALUES ($1,$2,'plot_maps','active')`, [o, id])
    return id
  }
  const pA = await project(orgA, 'va'), pB = await project(orgB, 'vb')
  await c.query(`UPDATE public.projects SET category='apartments' WHERE id=ANY($1)`, [[pA, pB]]).catch(() => {})
  const TV = await jiti.import(path.join(root, 'lib/dal/tower-view.ts'))
  const T = await jiti.import(path.join(root, 'lib/plots/towers.ts'))
  const ids = {}
  for (let f = 2; f <= 14; f++) for (const s of ['01', '02', '03']) {
    const num = `${f}${s}`.padStart(4, '0')
    ids[num] = (await one(`INSERT INTO public.inventory_items (org_id, project_id, unit_number, tower_name, floor_number, category, area_value, area_unit, total_price, status)
      VALUES ($1,$2,$3,'Tower A',$4,'apartments',1200,'sqft',9000000,$5) RETURNING id`, [orgA, pA, num, f, f === 14 && s === '02' ? 'sold' : f === 9 && s === '01' ? 'booked' : 'available'])).id
  }
  try {
    let req, version, layout
    await test('staff get a draft (Rio engine), then import typical-plan outlines 01 / 02 / 03', async () => {
      const t = await M.startMapRequestUpload(sdb, orgA); assert.ok(t)
      const { error } = await sdb.storage.from(M.MAP_REQUEST_BUCKET).uploadToSignedUrl(t.path, t.token, DXF, { contentType: 'application/octet-stream' })
      assert.equal(error, null, error?.message)
      const r = await M.submitMapRequest(sdb, { orgId: orgA, projectId: pA, profileId: manager.profile, path: t.path, fileName: 'tower-a.dxf', note: null, scope: { towerName: 'Tower A', floorInfo: '2-14' } })
      assert.equal(r.ok, true, r.error); req = r.id
      const e = await M.runMapEngine(sdb, { id: req, staffUserId: staff.auth }); assert.equal(e.ok, true, e.error); version = e.versionId
      layout = (await one('SELECT layout_id FROM public.plot_map_versions WHERE id=$1', [version])).layout_id
      const json = JSON.stringify({ plots: [{ plot_number: '01', polygon_2d_norm: sq(0.1, 0.1) }, { plot_number: '02', polygon_2d_norm: sq(0.4, 0.1) }, { plot_number: '03', polygon_2d_norm: sq(0.7, 0.1) }] })
      const i = await ST.importToDraft(sdb, { orgId: orgA, versionId: version, staffProfileId: staff.profile, format: 'blender_json', text: json, mode: 'replace' })
      assert.equal(i.ok, true, i.error)
      const labels = (await c.query('SELECT label FROM public.plot_map_shapes WHERE version_id=$1 ORDER BY label', [version])).rows.map((x) => x.label)
      assert.deepEqual(labels, ['01', '02', '03'])
      assert.equal((await one('SELECT view_type FROM public.plot_map_versions WHERE id=$1', [version])).view_type, 'masterplan', 'default')
    })

    await test('binding: a tower and a floor range, validated by the function and by the database', async () => {
      const bind = (o) => ST.setFloorBinding(sdb, { orgId: orgA, versionId: version, viewType: 'tower_floor_plan', ...o })
      assert.equal((await bind({ towerName: '', floorFrom: 2, floorTo: 14 })).status, 422, 'tower required')
      assert.equal((await bind({ towerName: 'Tower A', floorFrom: 14, floorTo: 2 })).status, 422, 'reversed range')
      assert.equal((await bind({ towerName: 'Tower A', floorFrom: null, floorTo: 14 })).status, 422, 'open range')
      assert.equal((await ST.setFloorBinding(sdb, { orgId: orgB, versionId: version, viewType: 'tower_floor_plan', towerName: 'Tower A', floorFrom: 2, floorTo: 14 })).status, 404, 'another workspace')
      // The database enforces it too, whatever the caller.
      await assert.rejects(c.query(`UPDATE public.plot_map_versions SET view_type='tower_floor_plan' WHERE id=$1`, [version]), /tower_binding_check|violates check/)
      await assert.rejects(c.query(`UPDATE public.plot_map_versions SET view_type='tower_floor_plan', tower_name='A', floor_from=9, floor_to=3 WHERE id=$1`, [version]), /tower_binding_check|violates check/)
      await assert.rejects(c.query(`UPDATE public.plot_map_versions SET tower_name='A' WHERE id=$1`, [version]), /tower_binding_check|violates check/, 'a masterplan has no tower')
      await assert.rejects(c.query(`UPDATE public.plot_map_versions SET view_type='skyscraper' WHERE id=$1`, [version]), /view_type_check|violates check/)
      const ok = await bind({ towerName: 'Tower A', floorFrom: 2, floorTo: 14 }); assert.equal(ok.ok, true, ok.error)
      const row = await one('SELECT view_type, tower_name, floor_from, floor_to FROM public.plot_map_versions WHERE id=$1', [version])
      assert.deepEqual(row, { view_type: 'tower_floor_plan', tower_name: 'Tower A', floor_from: 2, floor_to: 14 })
    })

    await test('staff send the draft; the client approves it live; the binding is then frozen', async () => {
      assert.equal((await M.staffMapRequestAction(sdb, { id: req, staffUserId: staff.auth, staffLabel: 'Asha', action: 'send', message: 'Typical plan ready' })).ok, true)
      const g = await M.goLive(sdb, { orgId: orgA, profileId: owner.profile, id: req, links: [] })
      assert.equal(g.ok, true, g.error)
      assert.equal((await one('SELECT status FROM public.plot_layouts WHERE id=$1', [layout])).status, 'published')
      await assert.rejects(c.query(`UPDATE public.plot_map_versions SET floor_to = 20 WHERE id=$1`, [version]), /only on a draft|published/)
      assert.equal((await ST.setFloorBinding(sdb, { orgId: orgA, versionId: version, viewType: 'masterplan' })).status, 409)
    })

    await test('the Tower view reads the live floor plan and the tower, scoped to its workspace and project', async () => {
      const plans = await TV.listFloorPlans(orgA, pA)
      assert.equal(plans.length, 1)
      const p = plans[0]
      assert.deepEqual([p.tower, p.floorFrom, p.floorTo, p.layoutId], ['Tower A', 2, 14, layout])
      assert.deepEqual(p.shapes.map((s) => s.key).sort(), ['01', '02', '03'])
      assert.deepEqual(await TV.listFloorPlans(orgB, pA), [], 'another workspace sees nothing')
      assert.deepEqual(await TV.listFloorPlans(orgA, pB), [], 'another project sees nothing')
      assert.deepEqual(await TV.listTowerUnits(orgB, pA, true), [])
      const towers = T.buildTowers(await TV.listTowerUnits(orgA, pA, true)).towers
      assert.equal(towers.length, 1); assert.equal(towers[0].floors.length, 13); assert.equal(towers[0].floors[0].floor, 14)
      // Map once, apply to a range: the same outlines show each floor's own live statuses.
      const statusAt = (floor, key) => T.unitAt(towers[0], floor, key).status
      assert.equal(T.inFloorRange(9, p.floorFrom, p.floorTo), true)
      assert.equal(statusAt(9, '01'), 'booked'); assert.equal(statusAt(14, '02'), 'sold'); assert.equal(statusAt(5, '03'), 'available')
      assert.equal(T.inFloorRange(15, p.floorFrom, p.floorTo), false)
      // A live change shows straight away (no republish).
      await c.query(`UPDATE public.inventory_items SET status='on_hold' WHERE id=$1`, [ids['0501']])
      const again = T.buildTowers(await TV.listTowerUnits(orgA, pA, true)).towers[0]
      assert.equal(T.unitAt(again, 5, '01').status, 'on_hold')
    })

    await test('a floor plan is not a map of its own; the masterplan list is unaffected', async () => {
      const mp = await one(`SELECT count(*) n FROM public.plot_map_versions WHERE org_id=$1 AND view_type='masterplan'`, [orgA])
      assert.equal(Number(mp.n), 0)
      assert.equal(await count(`SELECT count(*) n FROM public.plot_map_versions WHERE org_id=$1 AND view_type='tower_floor_plan'`, [orgA]), 1)
      assert.equal(await count(`SELECT count(*) n FROM public.plot_map_versions WHERE org_id=$1 AND view_type='tower_floor_plan'`, [orgB]), 0)
    })

    await test('the new guard function is server-only', async () => {
      for (const role of ['anon', 'authenticated']) assert.equal((await one(`SELECT has_function_privilege($1, 'public.guard_plot_map_version_tower()', 'EXECUTE') p`, [role])).p, false, role)
    })
  } finally {
    await c.query('DELETE FROM public.plot_map_support_tickets WHERE org_id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.query('DELETE FROM public.plot_map_setup_requests WHERE org_id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.query('DELETE FROM public.project_addons WHERE org_id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.query(`DELETE FROM auth.users WHERE id = ANY($1)`, [authIds]).catch(() => {})
    await c.end()
  }
  console.log(`\nP83 tower floor plans: ${passed} checks passed.`)
}
main().catch((e) => { console.error(e); process.exit(1) })
