// tests/db-integration/p81-plot-map-unify.test.mjs — migration 20260137 against a real database: one resolver
// (plot_map_live_links, security invoker, service role only) gives the live plot→unit links of both version maps and
// legacy SVG maps, so public enquiries and usage counts see every map; request scope (phase / tower / floor) is fixed;
// DWG files are accepted but never traced; Support / Manage tickets are server-only, tied to a live map of the same
// workspace, one open per kind, guarded statuses, audited and notified.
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

const g = (...pairs) => pairs.map(([c, v]) => `${c}\n${v}`).join('\n')
const lw = (pts) => g([0, 'LWPOLYLINE'], [8, 'PLOTS'], [90, pts.length], [70, 1]) + '\n' + pts.map(([x, y]) => g([10, x], [20, y])).join('\n')
const text = (x, y, s) => g([0, 'TEXT'], [8, 'NUMBERS'], [10, x], [20, y], [40, 2], [1, s])
const rect = (x, y) => [[x, y], [x + 20, y], [x + 20, y + 30], [x, y + 30]]
const DXF = new TextEncoder().encode([g([0, 'SECTION'], [2, 'ENTITIES']),
  lw([[0, 0], [130, 0], [130, 60], [0, 60]]),
  lw(rect(10, 10)), text(18, 24, 'R1'), lw(rect(40, 10)), text(48, 24, 'R2'), lw(rect(70, 10)), text(78, 24, 'R3'), lw(rect(100, 10)), text(108, 24, 'R9'),
  g([0, 'ENDSEC'], [0, 'EOF'])].join('\n') + '\n')

async function main() {
  if (!globalThis.WebSocket) globalThis.WebSocket = class UnusedRealtimeTransport {}
  const jiti = createJiti(import.meta.url, { alias: { '@': root } })
  const { createServiceClient } = await jiti.import(path.join(root, 'lib/supabase/server.ts'))
  const M = await jiti.import(path.join(root, 'lib/plots/map-requests.ts'))
  const K = await jiti.import(path.join(root, 'lib/plots/map-tickets.ts'))
  const L = await jiti.import(path.join(root, 'lib/plots/live-links.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (sql, args) => (await c.query(sql, args)).rows[0]
  const count = async (sql, args) => Number((await one(sql, args)).n)
  console.log('P81 — UNIFIED PLOT MAP (live links, scope, tickets)')

  const org = async (tag) => (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Map ${tag} ${RUN}`, `p81${tag}-${RUN}`])).id
  const orgA = await org('a'), orgB = await org('b')
  const authIds = []
  const person = async (label, orgId, role) => {
    const id = crypto.randomUUID(); authIds.push(id)
    await c.query(`INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud)
      VALUES ($1, '00000000-0000-0000-0000-000000000000', $2, '', now(), '{}', '{}', now(), now(), 'authenticated', 'authenticated')`, [id, `p81-${label.replace(/\W/g, '')}-${RUN}@example.test`])
    const p = await one('SELECT id FROM public.profiles WHERE auth_user_id = $1', [id]) ?? await one('INSERT INTO public.profiles (auth_user_id, full_name) VALUES ($1, $2) RETURNING id', [id, label])
    if (orgId) await c.query(`INSERT INTO public.org_members (org_id, profile_id, role, status) VALUES ($1, $2, $3, 'active')`, [orgId, p.id, role])
    return { profile: p.id, auth: id }
  }
  const owner = await person('Owner A', orgA, 'owner')
  const manager = await person('Manager A', orgA, 'manager')
  const ownerB = await person('Owner B', orgB, 'owner')
  const staff = await person('Staff', null, null)
  const project = async (o, slug) => {
    const id = (await one(`INSERT INTO public.projects (org_id, name, slug, category) VALUES ($1,$2,$3,'plotted_developments') RETURNING id`, [o, `Ridge ${slug}`, `${slug}-${RUN}`])).id
    await c.query(`INSERT INTO public.project_addons (org_id, project_id, addon, status) VALUES ($1,$2,'plot_maps','active')`, [o, id])
    return id
  }
  const pA = await project(orgA, 'ra'), pA2 = await project(orgA, 'rb'), pB = await project(orgB, 'rc')
  const units = {}
  for (const n of ['R1', 'R2', 'R3']) units[n] = (await one(`INSERT INTO public.inventory_items (org_id, project_id, unit_number, category, area_value, area_unit, plot_area, total_price, status)
    VALUES ($1,$2,$3,'plotted_developments',200,'sqyd',200,4000000,'available') RETURNING id`, [orgA, pA, n])).id
  const send = async (o, p, by, bytes = DXF, name = 'layout.dxf') => {
    const t = await M.startMapRequestUpload(sdb, o); assert.ok(t)
    const { error } = await sdb.storage.from(M.MAP_REQUEST_BUCKET).uploadToSignedUrl(t.path, t.token, bytes, { contentType: 'application/octet-stream' })
    assert.equal(error, null, error?.message)
    return M.submitMapRequest(sdb, { orgId: o, projectId: p, profileId: by, path: t.path, fileName: name, note: 'Phase 1 only', scope: { phaseName: 'Phase 1', towerName: null, floorInfo: null } })
  }

  try {
    await test('the resolver and the ticket table are server-only', async () => {
      for (const role of ['anon', 'authenticated']) {
        assert.equal((await one(`SELECT has_function_privilege($1, 'public.plot_map_live_links(uuid[])', 'EXECUTE') p`, [role])).p, false, role)
        for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE'])
          assert.equal((await one(`SELECT has_table_privilege($1, 'public.plot_map_support_tickets', $2) p`, [role, priv])).p, false, `${role} ${priv}`)
      }
      assert.equal((await one(`SELECT has_function_privilege('service_role', 'public.plot_map_live_links(uuid[])', 'EXECUTE') p`)).p, true)
      assert.equal((await one(`SELECT relrowsecurity r FROM pg_class WHERE oid = 'public.plot_map_support_tickets'::regclass`)).r, true)
      assert.equal((await one(`SELECT prosecdef d FROM pg_proc WHERE oid = 'public.plot_map_live_links(uuid[])'::regprocedure`)).d, false, 'security invoker')
    })

    let req, version, layout
    await test('submit stores phase / tower / floor scope, which cannot be changed later', async () => {
      const r = await send(orgA, pA, manager.profile); assert.equal(r.ok, true, r.error); req = r.id
      const row = await one('SELECT phase_name, tower_name, floor_info FROM public.plot_map_setup_requests WHERE id=$1', [req])
      assert.equal(row.phase_name, 'Phase 1'); assert.equal(row.tower_name, null)
      await assert.rejects(c.query(`UPDATE public.plot_map_setup_requests SET phase_name='Phase 2' WHERE id=$1`, [req]))
      await assert.rejects(c.query(`UPDATE public.plot_map_setup_requests SET tower_name='A' WHERE id=$1`, [req]))
    })

    await test('a DWG is accepted as a file kind but never traced', async () => {
      const dwg = new Uint8Array(256); dwg.set(new TextEncoder().encode('AC1032'))
      const k = M.classifyMapFile(dwg, 'site.dwg'); assert.equal(k.ok, true, k.error); assert.equal(k.kind, 'dwg')
      const r = await send(orgA, pA2, owner.profile, dwg, 'site.dwg'); assert.equal(r.ok, true, r.error)
      assert.equal((await one('SELECT file_kind FROM public.plot_map_setup_requests WHERE id=$1', [r.id])).file_kind, 'dwg')
      assert.equal((await M.runMapEngine(sdb, { id: r.id, staffUserId: staff.auth })).status, 422)
      assert.equal((await M.memberMapRequestAction(sdb, { orgId: orgA, profileId: owner.profile, id: r.id, action: 'cancel', note: null })).ok, true)
    })

    await test('a map published from a version resolves its plots to units', async () => {
      const e = await M.runMapEngine(sdb, { id: req, staffUserId: staff.auth }); assert.equal(e.ok, true, e.error); version = e.versionId
      assert.equal((await M.staffMapRequestAction(sdb, { id: req, staffUserId: staff.auth, staffLabel: 'Asha', action: 'send', message: null })).ok, true)
      const shape = Object.fromEntries((await c.query('SELECT label, id FROM public.plot_map_shapes WHERE version_id=$1', [version])).rows.map((s) => [s.label, s.id]))
      const g = await M.goLive(sdb, { orgId: orgA, profileId: owner.profile, id: req, links: [{ shapeId: shape.R1, unitId: units.R1 }, { shapeId: shape.R2, unitId: units.R2 }] })
      assert.equal(g.ok, true, g.error)
      layout = (await one('SELECT layout_id FROM public.plot_map_versions WHERE id=$1', [version])).layout_id
      const links = await L.liveLinks(sdb, [layout])
      assert.deepEqual(links.map((l) => `${l.label}:${l.unitId}`).sort(), [`R1:${units.R1}`, `R2:${units.R2}`])
      // The enquiry lookup (app/api/public/plot-maps/[token]/enquiry) finds the unit by plot label within the org.
      const { data } = await sdb.from('inventory_items').select('id').eq('org_id', orgA).in('id', links.map((l) => l.unitId)).eq('unit_number', 'R1')
      assert.deepEqual(data.map((d) => d.id), [units.R1])
    })

    let legacy
    await test('a legacy SVG map without a published version resolves through its saved links; both in one call', async () => {
      legacy = (await one(`INSERT INTO public.plot_layouts (org_id, project_id, name, view_box, geometry, status, published_at)
        VALUES ($1,$2,'Old SVG','0 0 100 100','{"shapes":[]}','published',now()) RETURNING id`, [orgA, pA])).id
      await c.query(`INSERT INTO public.plot_layout_links (layout_id, org_id, shape_key, unit_id) VALUES ($1,$2,'R3',$3)`, [legacy, orgA, units.R3])
      const links = await L.liveLinks(sdb, [layout, legacy])
      assert.equal(links.length, 3)
      assert.deepEqual(links.filter((l) => l.layoutId === legacy).map((l) => l.unitId), [units.R3])
      assert.deepEqual(await L.liveLinks(sdb, []), [])
    })

    let ticket
    await test('tickets: only on a live map of this workspace; one open per kind; problem reports are high priority', async () => {
      assert.equal((await K.raiseMapTicket(sdb, { orgId: orgB, projectId: pA, layoutId: layout, profileId: ownerB.profile, kind: 'issue_report', message: 'Plot R1 is misplaced' })).status, 404)
      const draft = (await one(`INSERT INTO public.plot_layouts (org_id, project_id, name, view_box, geometry) VALUES ($1,$2,'Draft','0 0 10 10','{"shapes":[]}') RETURNING id`, [orgA, pA])).id
      assert.equal((await K.raiseMapTicket(sdb, { orgId: orgA, projectId: pA, layoutId: draft, profileId: owner.profile, kind: 'map_update', message: 'Please update' })).status, 409)
      assert.equal((await K.raiseMapTicket(sdb, { orgId: orgA, projectId: pA, layoutId: layout, profileId: owner.profile, kind: 'issue_report', message: 'x' })).status, 400)
      const r = await K.raiseMapTicket(sdb, { orgId: orgA, projectId: pA, layoutId: layout, profileId: manager.profile, kind: 'issue_report', message: 'Plot R1 sits on the road' })
      assert.equal(r.ok, true, r.error); ticket = r.id
      assert.equal((await one('SELECT priority, status FROM public.plot_map_support_tickets WHERE id=$1', [ticket])).priority, 'high')
      assert.equal((await K.raiseMapTicket(sdb, { orgId: orgA, projectId: pA, layoutId: layout, profileId: owner.profile, kind: 'issue_report', message: 'again please' })).status, 409)
      const u = await K.raiseMapTicket(sdb, { orgId: orgA, projectId: pA, layoutId: layout, profileId: owner.profile, kind: 'removal', message: 'Phase closed' })
      assert.equal(u.ok, true); assert.equal((await one('SELECT priority FROM public.plot_map_support_tickets WHERE id=$1', [u.id])).priority, 'normal')
      assert.equal(await count(`SELECT count(*) n FROM public.org_audit_logs WHERE target_id=$1 AND action='plot_map.ticket_issue_report'`, [ticket]), 1)
      assert.ok((await K.projectMapTickets(sdb, orgA, pA)).some((t) => t.id === ticket))
      assert.equal((await K.projectMapTickets(sdb, orgB, pA)).length, 0, 'other workspace sees none')
      assert.ok(await K.countOpenMapTickets(sdb) >= 2)
    })

    await test('ticket guard: no cross-workspace map, starts open, identity fixed, no skipping back, closed is final', async () => {
      await assert.rejects(c.query(`INSERT INTO public.plot_map_support_tickets (org_id, project_id, layout_id, kind, message) VALUES ($1,$2,$3,'map_update','hello')`, [orgB, pB, layout]), 'foreign layout')
      await assert.rejects(c.query(`INSERT INTO public.plot_map_support_tickets (org_id, project_id, layout_id, kind, message, status, closed_at) VALUES ($1,$2,$3,'map_update','hello','resolved',now())`, [orgA, pA, layout]), 'must start open')
      await assert.rejects(c.query(`UPDATE public.plot_map_support_tickets SET org_id=$2 WHERE id=$1`, [ticket, orgB]))
      await assert.rejects(c.query(`UPDATE public.plot_map_support_tickets SET message='changed' WHERE id=$1`, [ticket]))
      assert.equal((await K.staffTicketAction(sdb, { id: ticket, staffUserId: staff.auth, staffLabel: 'Asha', action: 'decline', reply: null })).status, 400, 'decline needs a reason')
      assert.equal((await K.staffTicketAction(sdb, { id: ticket, staffUserId: staff.auth, staffLabel: 'Asha', action: 'start', reply: null })).ok, true)
      await assert.rejects(c.query(`UPDATE public.plot_map_support_tickets SET status='open' WHERE id=$1`, [ticket]), 'no going back')
      const done = await K.staffTicketAction(sdb, { id: ticket, staffUserId: staff.auth, staffLabel: 'Asha', action: 'resolve', reply: 'Moved R1.' })
      assert.equal(done.ok, true); assert.equal(done.orgId, orgA)
      const row = await one('SELECT status, staff_reply, handled_by, closed_at FROM public.plot_map_support_tickets WHERE id=$1', [ticket])
      assert.equal(row.status, 'resolved'); assert.equal(row.staff_reply, 'Moved R1.'); assert.equal(row.handled_by, staff.auth); assert.ok(row.closed_at)
      await assert.rejects(c.query(`UPDATE public.plot_map_support_tickets SET staff_reply='x' WHERE id=$1`, [ticket]), 'closed is final')
      assert.equal((await K.staffTicketAction(sdb, { id: ticket, staffUserId: staff.auth, staffLabel: 'Asha', action: 'start', reply: null })).status, 409)
      assert.ok(await count(`SELECT count(*) n FROM public.notifications WHERE org_id=$1 AND type='plot_map'`, [orgA]) >= 1)
      // A closed ticket frees the kind for a new report.
      assert.equal((await K.raiseMapTicket(sdb, { orgId: orgA, projectId: pA, layoutId: layout, profileId: owner.profile, kind: 'issue_report', message: 'R2 too' })).ok, true)
    })
  } finally {
    await c.query('DELETE FROM public.plot_map_support_tickets WHERE org_id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.query('DELETE FROM public.plot_map_setup_requests WHERE org_id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.query('DELETE FROM public.project_addons WHERE org_id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.query(`DELETE FROM auth.users WHERE id = ANY($1)`, [authIds]).catch(() => {})
    await c.end()
  }
  console.log(`\nP81 unified plot map: ${passed} checks passed.`)
}
main().catch((e) => { console.error(e); process.exit(1) })
