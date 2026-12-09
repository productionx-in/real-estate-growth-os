// tests/db-integration/p82-plot-map-studio.test.mjs — PR 2b mandatory regression, against a real database
// (migration 20260138): the client uploads a blueprint → the Console sees it → staff run Rio Auto-Extract, upload a 3D
// backdrop and bulk-import Blender JSON (manual fallback, no Rio) → plot numbers auto-link inventory ("P-12" ↔ "12")
// → staff send the draft → the client approves and it goes live → the client reports a block issue → staff create a
// fix draft from the live map (the live map stays up), adjust a polygon and republish → staff pause / resume, archive
// on the client's removal request and 1-click restore. Strict server-side checks: functions are service-role only,
// lifecycle changes go only through the function, other workspaces' ids fail, and staff never receive unit numbers.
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
  console.log('P82 — PLOT MAP STUDIO (import, QA, backdrop, fix drafts, lifecycle)')

  const org = async (tag) => (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Studio ${tag} ${RUN}`, `p82${tag}-${RUN}`])).id
  const orgA = await org('a'), orgB = await org('b')
  const authIds = []
  const person = async (label, orgId, role) => {
    const { data: au, error } = await sdb.auth.admin.createUser({ email: `p82-${label.replace(/\W/g, '')}-${RUN}@repx-mail-check.com`, password: `Pw-${RUN}-Xy9!long`, email_confirm: true, user_metadata: { full_name: label } })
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
  const units = {}
  for (const n of ['R1', 'R2', 'R3', '12']) units[n] = (await one(`INSERT INTO public.inventory_items (org_id, project_id, unit_number, category, area_value, area_unit, plot_area, total_price, status)
    VALUES ($1,$2,$3,'plotted_developments',200,'sqyd',200,4000000,'available') RETURNING id`, [orgA, pA, n])).id

  try {
    await test('the Studio functions are server-only (service role), security definer, with a fixed search path', async () => {
      for (const f of ['public.plot_layout_lifecycle(uuid,uuid,uuid,text,text,uuid)', 'public.plot_map_create_fix_draft(uuid,uuid,uuid,uuid,text,text,text)', 'public.plot_map_publish_fix(uuid,uuid,uuid,text)']) {
        for (const role of ['anon', 'authenticated']) assert.equal((await one(`SELECT has_function_privilege($1, $2, 'EXECUTE') p`, [role, f])).p, false, `${role} ${f}`)
        assert.equal((await one(`SELECT has_function_privilege('service_role', $1, 'EXECUTE') p`, [f])).p, true, f)
        const d = await one(`SELECT prosecdef, proconfig FROM pg_proc WHERE oid = $1::regprocedure`, [f])
        assert.equal(d.prosecdef, true); assert.ok(d.proconfig.some((x) => x.startsWith('search_path=')), f)
      }
    })

    let req, version, layout
    await test('client uploads a blueprint → the Console sees it under New Uploads', async () => {
      const t = await M.startMapRequestUpload(sdb, orgA); assert.ok(t)
      const { error } = await sdb.storage.from(M.MAP_REQUEST_BUCKET).uploadToSignedUrl(t.path, t.token, DXF, { contentType: 'application/octet-stream' })
      assert.equal(error, null, error?.message)
      const r = await M.submitMapRequest(sdb, { orgId: orgA, projectId: pA, profileId: manager.profile, path: t.path, fileName: 'phase1.dxf', note: null, scope: { phaseName: 'Phase 1' } })
      assert.equal(r.ok, true, r.error); req = r.id
      const queue = await M.staffMapQueue(sdb, ['pending_review'])
      const row = queue.find((q) => q.id === req)
      assert.ok(row); assert.equal(row.phase_name, 'Phase 1'); assert.equal(row.client_message, null)
      assert.equal('unit_number' in row, false)
    })

    await test('Rio Auto-Extract makes a draft; staff add a 3D backdrop (WebP → PNG at the page size, beside the page)', async () => {
      const e = await M.runMapEngine(sdb, { id: req, staffUserId: staff.auth }); assert.equal(e.ok, true, e.error); version = e.versionId
      const v = await one('SELECT layout_id, image_path, image_width w, image_height h FROM public.plot_map_versions WHERE id=$1', [version]); layout = v.layout_id
      const wrong = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#88aa88' } }).png().toBuffer()
      assert.equal((await ST.setBackdrop(sdb, { orgId: orgA, versionId: version, bytes: new Uint8Array(wrong) })).status, 422, 'wrong framing refused')
      const webp = await sharp({ create: { width: Math.round(v.w / 2), height: Math.round(v.h / 2), channels: 3, background: '#88aa88' } }).webp().toBuffer()
      assert.equal((await ST.setBackdrop(sdb, { orgId: orgB, versionId: version, bytes: new Uint8Array(webp) })).status, 404, 'another workspace id')
      const b = await ST.setBackdrop(sdb, { orgId: orgA, versionId: version, bytes: new Uint8Array(webp) }); assert.equal(b.ok, true, b.error)
      const row = await one('SELECT backdrop_path FROM public.plot_map_versions WHERE id=$1', [version])
      assert.equal(row.backdrop_path, v.image_path.replace(/page\.png$/, 'backdrop.png'))
      const { data } = await sdb.storage.from(PLOT_MAP_BUCKET).download(row.backdrop_path)
      const meta = await sharp(Buffer.from(await data.arrayBuffer())).metadata()
      assert.deepEqual([meta.format, meta.width, meta.height], ['png', v.w, v.h])
      // The guard: a backdrop path must sit beside the version's own page.
      await assert.rejects(c.query(`UPDATE public.plot_map_versions SET backdrop_path = $2 WHERE id=$1`, [version, `org/${orgA}/project/${pA}/versions/${crypto.randomUUID()}/backdrop.png`]))
    })

    await test('bulk import of Blender JSON (manual fallback) merges by plot number; QA and auto-link counts, never unit numbers', async () => {
      const json = JSON.stringify({ plots: [
        { plot_number: 'R1', area_sqyd: 200, polygon_2d_norm: sq(0.1, 0.2) },
        { plot_number: 'P-12', area_sqyd: 180, polygon_2d_norm: sq(0.8, 0.7) },
        { plot_number: 'Bad', polygon_2d_norm: [[0, 0], [2, 2], [0, 1]] },
      ] })
      assert.equal((await ST.importToDraft(sdb, { orgId: orgB, versionId: version, staffProfileId: staff.profile, format: 'blender_json', text: json, mode: 'merge' })).status, 404, 'cross-workspace')
      const r = await ST.importToDraft(sdb, { orgId: orgA, versionId: version, staffProfileId: staff.profile, format: 'blender_json', text: json, mode: 'merge' })
      assert.equal(r.ok, true, r.error)
      assert.deepEqual([r.imported, r.added, r.updated, r.skipped.length], [2, 1, 1, 1])
      const labels = (await c.query('SELECT label FROM public.plot_map_shapes WHERE version_id=$1 ORDER BY label', [version])).rows.map((x) => x.label)
      assert.deepEqual(labels, ['P-12', 'R1', 'R2', 'R3'])
      const qa = await ST.versionQa(sdb, orgA, version)
      assert.equal(qa.total, 4); assert.deepEqual(qa.links, { linked: 0, matchable: 4, unmatched: 0 })
      assert.doesNotMatch(JSON.stringify(qa), new RegExp(Object.values(units).join('|')), 'no unit ids')
      assert.equal(await ST.versionQa(sdb, orgB, version), null)
    })

    await test('staff send the draft; the client approves with the suggested links (P-12 → unit 12) and it goes live with the backdrop', async () => {
      assert.equal((await M.staffMapRequestAction(sdb, { id: req, staffUserId: staff.auth, staffLabel: 'Asha', action: 'send', message: 'Ready' })).ok, true)
      const r = await M.getMapRequest(sdb, req, orgA)
      const preview = await M.mapPreview(sdb, orgA, r)
      assert.ok(preview.imageUrl.includes('backdrop.png'), 'preview shows the backdrop')
      assert.deepEqual(Object.fromEntries(preview.suggestions.map((s) => [s.label, s.unitNumber])), { 'P-12': '12', R1: 'R1', R2: 'R2', R3: 'R3' })
      const g = await M.goLive(sdb, { orgId: orgA, profileId: owner.profile, id: req, links: preview.suggestions.map((s) => ({ shapeId: s.shapeId, unitId: s.unitId })) })
      assert.equal(g.ok, true, g.error)
      const l = await one('SELECT status, published_version_id FROM public.plot_layouts WHERE id=$1', [layout])
      assert.equal(l.status, 'published'); assert.equal(l.published_version_id, version)
      assert.equal((await L.liveLinks(sdb, [layout])).length, 4)
      // Once published, the backdrop is frozen with the version.
      assert.equal((await ST.setBackdrop(sdb, { orgId: orgA, versionId: version, bytes: null })).status, 409)
    })

    let ticket, fix
    await test('the client reports a block issue; staff create a fix draft from live — the live map stays up', async () => {
      const t = await K.raiseMapTicket(sdb, { orgId: orgA, projectId: pA, layoutId: layout, profileId: manager.profile, kind: 'issue_report', message: 'R1 overlaps the park' })
      assert.equal(t.ok, true, t.error); ticket = t.id
      // Before a fix draft exists staff cannot draw on the published version.
      await assert.rejects(c.query(`SELECT public.save_plot_map_shapes_as_staff($1, $2, $3, '[]'::jsonb)`, [orgA, version, staff.profile]))
      const f = await ST.createFixDraft(sdb, { ticketId: ticket, staffProfileId: staff.profile }); assert.equal(f.ok, true, f.error); fix = f.versionId
      assert.notEqual(fix, version)
      const again = await ST.createFixDraft(sdb, { ticketId: ticket, staffProfileId: staff.profile }); assert.equal(again.versionId, fix, 'one fix draft per ticket')
      const row = await one('SELECT status, version_id FROM public.plot_map_support_tickets WHERE id=$1', [ticket])
      assert.deepEqual([row.status, row.version_id], ['in_progress', fix])
      const v = await one('SELECT status, version_no, backdrop_path, document_id FROM public.plot_map_versions WHERE id=$1', [fix])
      assert.equal(v.status, 'draft'); assert.equal(v.version_no, 2); assert.ok(v.backdrop_path.includes(fix))
      assert.equal(await count('SELECT count(*) n FROM public.plot_map_shapes WHERE version_id=$1 AND unit_id IS NOT NULL', [fix]), 4, 'links copied')
      assert.equal((await one('SELECT published_version_id FROM public.plot_layouts WHERE id=$1', [layout])).published_version_id, version, 'still live')
      const { data } = await sdb.storage.from(PLOT_MAP_BUCKET).list(`org/${orgA}/project/${pA}/versions/${fix}`)
      assert.deepEqual(data.map((o) => o.name).sort(), ['backdrop.png', 'page.png', 'thumb.png'])
      // The function returns the open draft rather than making a second one, whatever paths are passed.
      assert.equal((await one(`SELECT public.plot_map_create_fix_draft($1,$2,$3,$4,$5,$6,NULL) v`, [orgA, ticket, staff.profile, crypto.randomUUID(), 'org/x/page.png', 'org/x/thumb.png'])).v, fix)
      // Another workspace's org id fails.
      await assert.rejects(c.query(`SELECT public.plot_map_create_fix_draft($1,$2,$3,$4,$5,$6,NULL)`, [orgB, ticket, staff.profile, crypto.randomUUID(), 'org/x/page.png', 'org/x/thumb.png']))
    })

    await test('staff adjust the polygon on the fix draft (link kept) and republish; the ticket closes and the client is told', async () => {
      const moved = JSON.stringify({ plots: [{ plot_number: 'R1', polygon_2d_norm: sq(0.3, 0.6) }] })
      const r = await ST.importToDraft(sdb, { orgId: orgA, versionId: fix, staffProfileId: staff.profile, format: 'blender_json', text: moved, mode: 'merge' })
      assert.equal(r.ok, true, r.error)
      assert.equal((await one(`SELECT unit_id FROM public.plot_map_shapes WHERE version_id=$1 AND label='R1'`, [fix])).unit_id, units.R1, 'link kept')
      const p = await ST.publishFix(sdb, { ticketId: ticket, staffProfileId: staff.profile, reply: 'R1 moved off the park.' }); assert.equal(p.ok, true, p.error)
      const l = await one('SELECT status, published_version_id FROM public.plot_layouts WHERE id=$1', [layout])
      assert.deepEqual([l.status, l.published_version_id], ['published', fix])
      assert.equal((await one('SELECT status FROM public.plot_map_versions WHERE id=$1', [version])).status, 'superseded')
      const t = await one('SELECT status, staff_reply FROM public.plot_map_support_tickets WHERE id=$1', [ticket])
      assert.deepEqual([t.status, t.staff_reply], ['resolved', 'R1 moved off the park.'])
      const pts = (await one(`SELECT points FROM public.plot_map_shapes WHERE version_id=$1 AND label='R1'`, [fix])).points
      assert.deepEqual(pts[0], [0.3, 0.6])
      assert.equal((await L.liveLinks(sdb, [layout])).find((x) => x.label === 'R1').unitId, units.R1)
      assert.equal(await count(`SELECT count(*) n FROM public.org_audit_logs WHERE org_id=$1 AND action IN ('plot_map.fix_draft','plot_map.fix_published')`, [orgA]), 2)
      assert.ok(await count(`SELECT count(*) n FROM public.notifications WHERE org_id=$1 AND dedupe_key=$2`, [orgA, `plot_map_fix:${ticket}`]) >= 1)
      assert.ok(await count(`SELECT count(*) n FROM public.customer_email_log WHERE org_id=$1 AND kind='plot_map_update'`, [orgA]) >= 1, 'e-mail queued')
      assert.ok(await count(`SELECT count(*) n FROM public.email_outbox WHERE org_id=$1 AND status='sent'`, [orgA]) >= 1, 'e-mail delivered (mock provider)')
      assert.equal((await ST.publishFix(sdb, { ticketId: ticket, staffProfileId: staff.profile, reply: null })).status, 409, 'closed')
    })

    await test('pause hides the map from buyer links; only the lifecycle function can change it; resume brings it back', async () => {
      const shared = async () => count(`SELECT count(*) n FROM public.plot_layouts WHERE id=$1 AND status='published'`, [layout])
      assert.equal((await ST.layoutLifecycle(sdb, { layoutId: layout, staffProfileId: staff.profile, action: 'pause', reason: null })).status, 400, 'reason needed')
      const p = await ST.layoutLifecycle(sdb, { layoutId: layout, staffProfileId: staff.profile, action: 'pause', reason: 'Price revision in progress' })
      assert.equal(p.ok, true, p.error); assert.equal(p.status, 'paused'); assert.equal(await shared(), 0)
      // The workspace's own publish switch (a plain update) cannot undo a pause.
      await assert.rejects(c.query(`UPDATE public.plot_layouts SET status='published' WHERE id=$1`, [layout]), /changed only by the RE team/)
      await assert.rejects(c.query(`UPDATE public.plot_layouts SET status='archived' WHERE id=$1`, [layout]))
      assert.equal((await ST.layoutLifecycle(sdb, { layoutId: layout, staffProfileId: staff.profile, action: 'pause', reason: 'again' })).status, 409)
      assert.equal((await K.raiseMapTicket(sdb, { orgId: orgA, projectId: pA, layoutId: layout, profileId: owner.profile, kind: 'issue_report', message: 'R2 wrong' })).status, 409, 'no issue reports on a paused map')
      const r = await ST.layoutLifecycle(sdb, { layoutId: layout, staffProfileId: staff.profile, action: 'resume', reason: null })
      assert.equal(r.status, 'published'); assert.equal(await shared(), 1)
      assert.equal((await one('SELECT paused_at FROM public.plot_layouts WHERE id=$1', [layout])).paused_at, null)
    })

    await test('another workspace’s ids fail; a removal ticket is closed by archiving; 1-click restore makes it live again', async () => {
      await assert.rejects(c.query(`SELECT public.plot_layout_lifecycle($1,$2,NULL,'pause','x',NULL)`, [orgB, layout]), /not found/)
      const u = await K.raiseMapTicket(sdb, { orgId: orgA, projectId: pA, layoutId: layout, profileId: owner.profile, kind: 'removal', message: 'Phase 1 sold out' })
      assert.equal(u.ok, true, u.error)
      assert.equal((await ST.createFixDraft(sdb, { ticketId: u.id, staffProfileId: staff.profile })).status, 409, 'removal is not fixed with a draft')
      const otherLayout = (await one(`INSERT INTO public.plot_layouts (org_id, project_id, name, view_box, geometry) VALUES ($1,$2,'B map','0 0 1 1','{"shapes":[]}') RETURNING id`, [orgB, pB])).id
      assert.equal((await ST.layoutLifecycle(sdb, { layoutId: otherLayout, staffProfileId: staff.profile, action: 'archive', reason: 'x', ticketId: u.id })).status, 409, 'ticket of another map')
      const a = await ST.layoutLifecycle(sdb, { layoutId: layout, staffProfileId: staff.profile, action: 'archive', reason: 'Sold out, archived on request', ticketId: u.id })
      assert.equal(a.ok, true, a.error); assert.equal(a.status, 'archived')
      assert.equal((await one('SELECT status FROM public.plot_map_support_tickets WHERE id=$1', [u.id])).status, 'resolved')
      assert.equal(await count(`SELECT count(*) n FROM public.plot_layouts WHERE id=$1 AND status='published'`, [layout]), 0)
      assert.ok((await ST.staffLayoutQueue(sdb, ['archived'])).some((x) => x.id === layout && x.linkedUnits === 4))
      const r = await ST.layoutLifecycle(sdb, { layoutId: layout, staffProfileId: staff.profile, action: 'restore', reason: null })
      assert.equal(r.status, 'published')
      const l = await one('SELECT status, published_version_id, archived_at FROM public.plot_layouts WHERE id=$1', [layout])
      assert.deepEqual([l.status, l.published_version_id, l.archived_at], ['published', fix, null])
      assert.equal((await L.liveLinks(sdb, [layout])).length, 4, 'links intact after restore')
      assert.equal(await count(`SELECT count(*) n FROM public.org_audit_logs WHERE org_id=$1 AND target_id=$2 AND action IN ('plot_map.pause','plot_map.resume','plot_map.archive','plot_map.restore')`, [orgA, layout]), 4)
      assert.equal(await count(`SELECT count(*) n FROM public.org_audit_logs WHERE org_id=$1 AND action LIKE 'plot_map.%'`, [orgB]), 0, 'nothing logged for the other workspace')
    })

    // 20260139: deleting a map (or its project) used to fail in the shape / request guards on the cascade.
    await test('a live map with fix drafts, tickets and a closed request can be deleted; then its project too', async () => {
      const D = await jiti.import(path.join(root, 'lib/dal/plot-layouts.ts'))
      assert.ok(await count('SELECT count(*) n FROM public.plot_map_shapes WHERE project_id=$1', [pA]) > 0, 'the map has outlines')
      const req = await count('SELECT count(*) n FROM public.plot_map_setup_requests WHERE layout_id=$1', [layout])
      assert.equal(await D.deleteLayout(orgA, layout), true)
      assert.equal(await count('SELECT count(*) n FROM public.plot_layouts WHERE id=$1', [layout]), 0)
      assert.equal(await count('SELECT count(*) n FROM public.plot_map_versions WHERE layout_id=$1', [layout]), 0)
      assert.equal(await count('SELECT count(*) n FROM public.plot_map_support_tickets WHERE layout_id=$1', [layout]), 0)
      assert.equal(await count(`SELECT count(*) n FROM public.plot_map_setup_requests WHERE project_id=$1 AND layout_id IS NULL AND version_id IS NULL AND status='live'`, [pA]), req, 'the request stays, unlinked')
      const { error } = await sdb.from('projects').delete().eq('id', pA).eq('org_id', orgA)
      assert.equal(error, null, error?.message)
      assert.equal(await count('SELECT count(*) n FROM public.plot_map_shapes WHERE project_id=$1', [pA]), 0)
      assert.ok(await count('SELECT count(*) n FROM public.plot_layouts WHERE project_id=$1', [pB]) >= 1, 'the other workspace keeps its map')
    })
  } finally {
    await c.query('DELETE FROM public.plot_map_support_tickets WHERE org_id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.query('DELETE FROM public.plot_map_setup_requests WHERE org_id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.query('DELETE FROM public.project_addons WHERE org_id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.query(`DELETE FROM auth.users WHERE id = ANY($1)`, [authIds]).catch(() => {})
    await c.end()
  }
  console.log(`\nP82 plot map studio: ${passed} checks passed.`)
}
main().catch((e) => { console.error(e); process.exit(1) })
