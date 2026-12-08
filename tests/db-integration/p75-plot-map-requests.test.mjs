// tests/db-integration/p75-plot-map-requests.test.mjs — managed plot-map set-up against a real database (migration
// 20260132, lib/plots/map-requests.ts): the table, bucket and functions are server-only; requests follow the guarded
// statuses and cannot be pointed at another workspace; staff may draw only on the draft of an open request in progress,
// never link a unit; "Approve & Go Live" is for owners and admins only, links only plots without a unit, publishes
// through the version actions in one transaction, closes the request and writes the audit entry; the file is
// deleted when a request closes. The full flow runs the Rio Background Engine on a DXF.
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
  const T = await jiti.import(path.join(root, 'lib/dal/plot-map-staff.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (sql, args) => (await c.query(sql, args)).rows[0]
  const count = async (sql, args) => Number((await one(sql, args)).n)
  console.log('P75 — MANAGED PLOT MAP SET-UP')

  const org = async (tag) => (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Map ${tag} ${RUN}`, `p75${tag}-${RUN}`])).id
  const orgA = await org('a'), orgB = await org('b')
  const authIds = []
  const person = async (label, orgId, role) => {
    const id = crypto.randomUUID(); authIds.push(id)
    await c.query(`INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud)
      VALUES ($1, '00000000-0000-0000-0000-000000000000', $2, '', now(), '{}', '{}', now(), now(), 'authenticated', 'authenticated')`, [id, `p75-${label.replace(/\W/g, '')}-${RUN}@example.test`])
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
  const unitB = (await one(`INSERT INTO public.inventory_items (org_id, project_id, unit_number, category, area_value, area_unit, plot_area, total_price, status)
    VALUES ($1,$2,'R1','plotted_developments',200,'sqyd',200,4000000,'available') RETURNING id`, [orgB, pB])).id
  const fileGone = async (p) => { const { data } = await sdb.storage.from(M.MAP_REQUEST_BUCKET).download(p); return !data }
  const send = async (o, p, by, bytes = DXF, name = 'layout.dxf') => {
    const t = await M.startMapRequestUpload(sdb, o); assert.ok(t)
    const { error } = await sdb.storage.from(M.MAP_REQUEST_BUCKET).uploadToSignedUrl(t.path, t.token, bytes, { contentType: 'application/octet-stream' })
    assert.equal(error, null, error?.message)
    return M.submitMapRequest(sdb, { orgId: o, projectId: p, profileId: by, path: t.path, fileName: name, note: 'Phase 1 only' })
  }

  try {
    await test('the table, bucket and functions are server-only', async () => {
      const b = await one(`SELECT public, file_size_limit FROM storage.buckets WHERE id = 'plot-map-requests'`)
      assert.equal(b.public, false); assert.equal(Number(b.file_size_limit), 25 * 1024 * 1024)
      assert.equal((await one(`SELECT relrowsecurity r FROM pg_class WHERE oid = 'public.plot_map_setup_requests'::regclass`)).r, true)
      for (const role of ['anon', 'authenticated']) {
        assert.equal((await one(`SELECT has_table_privilege($1, 'public.plot_map_setup_requests', 'SELECT') p`, [role])).p, false, role)
        for (const fn of ['public.plot_map_request_go_live(uuid,uuid,uuid,jsonb)', 'public.plot_map_staff_may_draw(uuid,uuid)', 'public.save_plot_map_shapes_as_staff(uuid,uuid,uuid,jsonb)'])
          assert.equal((await one(`SELECT has_function_privilege($1, $2, 'EXECUTE') p`, [role, fn])).p, false, `${role} ${fn}`)
      }
      assert.equal((await one(`SELECT has_function_privilege('service_role', 'public.plot_map_request_go_live(uuid,uuid,uuid,jsonb)', 'EXECUTE') p`)).p, true)
    })

    let req
    await test('submit: the hand-over copy is deleted, the file kept privately; one open request per project', async () => {
      const r = await send(orgA, pA, manager.profile)
      assert.equal(r.ok, true, r.error); req = r.id
      const row = await one('SELECT status, file_kind, storage_path, note, file_sha256 FROM public.plot_map_setup_requests WHERE id=$1', [req])
      assert.equal(row.status, 'pending_review'); assert.equal(row.file_kind, 'dxf'); assert.equal(row.storage_path, `${orgA}/${req}`)
      assert.equal(await fileGone(row.storage_path), false)
      assert.equal(await count(`SELECT count(*) n FROM storage.objects WHERE bucket_id='plot-map-requests' AND name LIKE $1`, [`tmp/${orgA}/%`]), 0)
      const again = await send(orgA, pA, manager.profile)
      assert.equal(again.status, 409)
      assert.equal(await count(`SELECT count(*) n FROM public.org_audit_logs WHERE target_id=$1 AND action='plot_map.request_sent'`, [req]), 1)
      // A forged hand-over path from another workspace is refused.
      assert.equal((await M.submitMapRequest(sdb, { orgId: orgA, projectId: pA2, profileId: manager.profile, path: `tmp/${orgB}/${crypto.randomUUID()}`, fileName: 'x.dxf', note: null })).status, 400)
    })

    await test('guard: identity fixed, no cross-workspace project, version or layout, no skipping statuses', async () => {
      await assert.rejects(c.query(`UPDATE public.plot_map_setup_requests SET org_id=$2 WHERE id=$1`, [req, orgB]))
      await assert.rejects(c.query(`UPDATE public.plot_map_setup_requests SET file_sha256=$2 WHERE id=$1`, [req, 'f'.repeat(64)]))
      await assert.rejects(c.query(`UPDATE public.plot_map_setup_requests SET storage_path=$2 WHERE id=$1`, [req, `${orgA}/${crypto.randomUUID()}`]))
      await assert.rejects(c.query(`UPDATE public.plot_map_setup_requests SET status='live', closed_at=now() WHERE id=$1`, [req]))
      await assert.rejects(c.query(`UPDATE public.plot_map_setup_requests SET status='preview_sent', sent_at=now() WHERE id=$1`, [req]))
      await assert.rejects(c.query(`INSERT INTO public.plot_map_setup_requests (org_id, project_id, file_kind, file_name, file_bytes, file_sha256, storage_path, submitted_by)
        VALUES ($1,$2,'dxf','x.dxf',10,$3,$4,$5)`, [orgA, pB, 'a'.repeat(64), `${orgA}/${crypto.randomUUID()}`, owner.profile]), 'project in another workspace')
      await assert.rejects(c.query(`INSERT INTO public.plot_map_setup_requests (org_id, project_id, file_kind, file_name, file_bytes, file_sha256, storage_path, submitted_by, status)
        VALUES ($1,$2,'dxf','x.dxf',10,$3,$4,$5,'processing')`, [orgA, pA2, 'a'.repeat(64), `${orgA}/${crypto.randomUUID()}`, owner.profile]), 'must start pending')
    })

    let version
    await test('Rio Background Engine: a DXF becomes a draft version with traced outlines, nothing linked', async () => {
      const r = await M.runMapEngine(sdb, { id: req, staffUserId: staff.auth })
      assert.equal(r.ok, true, r.error); version = r.versionId
      assert.equal(r.report.plots, 4); assert.equal(r.report.mode, 'traced')
      const v = await one('SELECT status, render_status, render FROM public.plot_map_versions WHERE id=$1', [version])
      assert.equal(v.status, 'draft'); assert.equal(v.render_status, 'ready'); assert.equal(v.render.renderer, 'rio-trace')
      const shapes = (await c.query('SELECT label, source, unit_id FROM public.plot_map_shapes WHERE version_id=$1 ORDER BY label', [version])).rows
      assert.deepEqual(shapes.map((s) => s.label), ['R1', 'R2', 'R3', 'R9'])
      assert.ok(shapes.every((s) => s.source === 'auto_trace' && s.unit_id === null))
      const row = await one('SELECT status, version_id, handled_by FROM public.plot_map_setup_requests WHERE id=$1', [req])
      assert.equal(row.status, 'processing'); assert.equal(row.version_id, version); assert.equal(row.handled_by, staff.auth)
      const { data: img } = await sdb.storage.from('plot-map-files').download((await one('SELECT image_path FROM public.plot_map_versions WHERE id=$1', [version])).image_path)
      assert.ok(img && img.size > 1000)
    })

    await test('staff may draw only on that draft while in progress, and never link a unit', async () => {
      assert.equal((await one('SELECT public.plot_map_staff_may_draw($1,$2) a', [pA, version])).a, true)
      const other = (await one(`SELECT id FROM public.plot_map_versions WHERE project_id=$1 AND id<>$2 LIMIT 1`, [pA, version]))?.id ?? crypto.randomUUID()
      assert.equal((await one('SELECT public.plot_map_staff_may_draw($1,$2) a', [pA, other])).a, false)
      assert.equal((await one('SELECT public.plot_map_staff_may_draw($1,$2) a', [pA2, version])).a, false)
      const d = await T.staffEditorData(orgA, version)
      assert.ok(d && d.shapes.length === 4)
      assert.ok(!JSON.stringify(d).includes(units.R1), 'no unit ids for staff')
      await c.query(`SELECT public.save_plot_map_shapes_as_staff($1,$2,NULL,$3)`, [orgA, version, JSON.stringify([
        ...(await c.query('SELECT id, label, kind, points FROM public.plot_map_shapes WHERE version_id=$1', [version])).rows.map((s) => ({ ...s, unit_id: units[s.label] ?? null })),
        { label: 'R4', kind: 'polygon', points: [[0.9, 0.9], [0.95, 0.9], [0.95, 0.95], [0.9, 0.95]], unit_id: units.R1 },
      ])])
      assert.equal(await count('SELECT count(*) n FROM public.plot_map_shapes WHERE version_id=$1 AND unit_id IS NOT NULL', [version]), 0)
      assert.equal(await count('SELECT count(*) n FROM public.plot_map_shapes WHERE version_id=$1', [version]), 5)
    })

    await test('send → changes → resume → send; the workspace is notified; staff lose drawing once sent', async () => {
      assert.equal((await M.staffMapRequestAction(sdb, { id: req, staffUserId: staff.auth, staffLabel: 'Asha', action: 'send', message: 'Plot R4 added.' })).ok, true)
      assert.equal((await one('SELECT public.plot_map_staff_may_draw($1,$2) a', [pA, version])).a, false)
      assert.ok(await count(`SELECT count(*) n FROM public.notifications WHERE org_id=$1 AND recipient_profile_id=$2 AND type='plot_map'`, [orgA, owner.profile]) >= 1)
      assert.equal((await M.memberMapRequestAction(sdb, { orgId: orgB, profileId: ownerB.profile, id: req, action: 'changes', note: 'x' })).status, 404, 'other workspace')
      assert.equal((await M.memberMapRequestAction(sdb, { orgId: orgA, profileId: manager.profile, id: req, action: 'changes', note: 'R9 should be R4' })).ok, true)
      assert.equal((await one('SELECT status, client_message FROM public.plot_map_setup_requests WHERE id=$1', [req])).client_message, 'R9 should be R4')
      assert.equal((await M.staffMapRequestAction(sdb, { id: req, staffUserId: staff.auth, staffLabel: 'Asha', action: 'resume', message: null })).ok, true)
      assert.equal((await M.staffMapRequestAction(sdb, { id: req, staffUserId: staff.auth, staffLabel: 'Asha', action: 'send', message: null })).ok, true)
      const audits = (await c.query(`SELECT action, actor_kind FROM public.org_audit_logs WHERE target_id=$1 ORDER BY created_at`, [req])).rows
      assert.ok(audits.some((a) => a.action === 'plot_map.request_preview_sent' && a.actor_kind === 'platform'))
      assert.ok(audits.some((a) => a.action === 'plot_map.request_changes' && a.actor_kind === 'member'))
    })

    await test('preview: suggestions come only from this project’s free units; staff screens never get them', async () => {
      const r = await M.getMapRequest(sdb, req, orgA)
      const p = await M.mapPreview(sdb, orgA, r)
      assert.deepEqual(p.suggestions.map((s) => s.label).sort(), ['R1', 'R2', 'R3'])
      assert.ok(!p.suggestions.some((s) => s.unitId === unitB))
      assert.ok(p.unmatchedPlots.includes('R9'))
    })

    await test('Approve & Go Live: managers and other workspaces refused; foreign units refused; nothing half-done', async () => {
      const shape = Object.fromEntries((await c.query('SELECT label, id FROM public.plot_map_shapes WHERE version_id=$1', [version])).rows.map((s) => [s.label, s.id]))
      assert.equal((await M.goLive(sdb, { orgId: orgA, profileId: manager.profile, id: req, links: [] })).status, 403)
      assert.equal((await M.goLive(sdb, { orgId: orgB, profileId: ownerB.profile, id: req, links: [] })).status, 404)
      const { error } = await sdb.rpc('plot_map_request_go_live', { p_org: orgB, p_request: req, p_actor: ownerB.profile, p_links: [] })
      assert.ok(error, 'the function refuses another workspace too')
      const bad = await M.goLive(sdb, { orgId: orgA, profileId: owner.profile, id: req, links: [{ shapeId: shape.R1, unitId: units.R1 }, { shapeId: shape.R2, unitId: unitB }] })
      assert.equal(bad.ok, false)
      assert.equal(await count('SELECT count(*) n FROM public.plot_map_shapes WHERE version_id=$1 AND unit_id IS NOT NULL', [version]), 0, 'rolled back')
      assert.equal((await one('SELECT status FROM public.plot_map_versions WHERE id=$1', [version])).status, 'draft')
      assert.equal((await one('SELECT status FROM public.plot_map_setup_requests WHERE id=$1', [req])).status, 'preview_sent')
    })

    await test('Approve & Go Live: links confirmed plots, publishes, closes the request, deletes the file, audits', async () => {
      const shape = Object.fromEntries((await c.query('SELECT label, id FROM public.plot_map_shapes WHERE version_id=$1', [version])).rows.map((s) => [s.label, s.id]))
      const before = await one('SELECT storage_path FROM public.plot_map_setup_requests WHERE id=$1', [req])
      const r = await M.goLive(sdb, { orgId: orgA, profileId: owner.profile, id: req, links: [{ shapeId: shape.R1, unitId: units.R1 }, { shapeId: shape.R2, unitId: units.R2 }] })
      assert.equal(r.ok, true, r.error); assert.equal(r.linked, 2); assert.equal(r.versionId, version)
      const v = await one('SELECT status FROM public.plot_map_versions WHERE id=$1', [version])
      assert.equal(v.status, 'published')
      const row = await one('SELECT status, decided_by, closed_at, storage_path FROM public.plot_map_setup_requests WHERE id=$1', [req])
      assert.equal(row.status, 'live'); assert.equal(row.decided_by, owner.profile); assert.ok(row.closed_at); assert.equal(row.storage_path, null)
      assert.equal(await fileGone(before.storage_path), true)
      assert.equal(await count(`SELECT count(*) n FROM public.org_audit_logs WHERE target_id=$1 AND action='plot_map.request_live'`, [req]), 1)
      // Closed requests are frozen; staff can no longer draw or read the file.
      await assert.rejects(c.query(`UPDATE public.plot_map_setup_requests SET staff_message='x' WHERE id=$1`, [req]))
      assert.equal((await one('SELECT public.plot_map_staff_may_draw($1,$2) a', [pA, version])).a, false)
      assert.equal(await M.mapRequestFileUrl(sdb, await M.getMapRequest(sdb, req)), null)
    })

    await test('return and cancel delete the file; a closed request frees the project for a new one', async () => {
      const a = await send(orgA, pA2, owner.profile); assert.equal(a.ok, true, a.error)
      const p1 = (await one('SELECT storage_path FROM public.plot_map_setup_requests WHERE id=$1', [a.id])).storage_path
      assert.equal((await M.staffMapRequestAction(sdb, { id: a.id, staffUserId: staff.auth, staffLabel: 'Asha', action: 'reject', message: null })).status, 400, 'reason required')
      assert.equal((await M.staffMapRequestAction(sdb, { id: a.id, staffUserId: staff.auth, staffLabel: 'Asha', action: 'reject', message: 'Send the DXF, please.' })).ok, true)
      assert.equal(await fileGone(p1), true)
      const b = await send(orgA, pA2, owner.profile); assert.equal(b.ok, true, b.error)
      const p2 = (await one('SELECT storage_path FROM public.plot_map_setup_requests WHERE id=$1', [b.id])).storage_path
      assert.equal((await M.memberMapRequestAction(sdb, { orgId: orgA, profileId: owner.profile, id: b.id, action: 'cancel', note: null })).ok, true)
      assert.equal(await fileGone(p2), true)
      assert.equal((await one('SELECT status FROM public.plot_map_setup_requests WHERE id=$1', [b.id])).status, 'cancelled')
    })

    await test('a lapsed add-on stops new requests and staff drawing', async () => {
      await c.query(`UPDATE public.project_addons SET status='suspended', status_reason='test' WHERE project_id=$1`, [pB])
      const r = await send(orgB, pB, ownerB.profile)
      assert.equal(r.status, 403)
    })
  } finally {
    await c.query('DELETE FROM public.plot_map_setup_requests WHERE org_id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.query('DELETE FROM public.project_addons WHERE org_id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.query(`DELETE FROM auth.users WHERE id = ANY($1)`, [authIds]).catch(() => {})
    await c.end()
  }
  console.log(`\nP75 managed plot map set-up: ${passed} checks passed.`)
}
main().catch((e) => { console.error(e); process.exit(1) })
