// tests/db-integration/p78-unit-delete.test.mjs — deleting units (migration 20260134, lib/dal/unit-delete.ts) against
// the local Supabase stack: only an active booking, hold or blocking (or a sold unit) stops a delete; a unit with past
// bookings is archived and its number is free again; plot-map shapes on a published map are unlinked, never lost; bulk
// delete and bulk edit stay inside one workspace.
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
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }
const sq = (x, y) => [[x, y], [x + 0.05, y], [x + 0.05, y + 0.05], [x, y + 0.05]]

async function main() {
  if (!globalThis.WebSocket) globalThis.WebSocket = class UnusedRealtimeTransport {}
  const jiti = createJiti(import.meta.url, { alias: { '@': root } })
  const U = await jiti.import(path.join(root, 'lib/dal/unit-delete.ts'))
  const { createServiceClient } = await jiti.import(path.join(root, 'lib/supabase/server.ts'))
  const pg = await import('pg')
  const db = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await db.connect()
  const one = async (s, p) => (await db.query(s, p)).rows[0]
  const service = createServiceClient()

  console.log('P78 — DELETING UNITS (20260134)')
  const { data: au, error: auErr } = await service.auth.admin.createUser({ email: `p78-${RUN}@repx.test`, password: `Pw-${RUN}-Xy9!long`, email_confirm: true, user_metadata: { full_name: 'Owner P78' } })
  if (auErr) throw auErr
  const actor = (await one('SELECT id FROM public.profiles WHERE auth_user_id=$1', [au.user.id])).id
  const org = (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Units ${RUN}`, `units-${RUN}`])).id
  const other = (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Units2 ${RUN}`, `units2-${RUN}`])).id
  await db.query(`INSERT INTO public.org_members (org_id, profile_id, role) VALUES ($1,$2,'owner')`, [org, actor])
  const project = (await one(`INSERT INTO public.projects (org_id, name, slug, category) VALUES ($1,'Green Enclave',$2,'apartments') RETURNING id`, [org, `ge-${RUN}`])).id
  const unit = async (n, p = project, o = org) => (await one(`INSERT INTO public.inventory_items (org_id, project_id, unit_number, category, area_value, bhk_config, total_price, status)
    VALUES ($1,$2,$3,'apartments',1000,'2BHK',9000000,'available') RETURNING id`, [o, p, n])).id
  const lead = (await one(`INSERT INTO public.leads_all (org_id, name, phone) VALUES ($1,'Buyer P78','+919000078001') RETURNING id`, [org])).id
  const live = async (id) => !!(await one('SELECT 1 AS x FROM public.inventory_items WHERE id=$1', [id]))

  try {
    await test('create → book → release to Available → delete: archived (booking history keeps it), number free again', async () => {
      const u = await unit('A-101')
      const b = await one(`SELECT id, status FROM public.book_unit_atomic($1,$2,$3,9000000)`, [u, lead, actor])
      assert.equal(b.status, 'confirmed')
      // while the booking is active the delete is refused, naming the booking
      const blocked = await U.deleteUnit(org, u, actor)
      assert.equal(blocked.result, 'blocked'); assert.equal(blocked.blocker.reason, 'active_booking'); assert.equal(blocked.blocker.booking_id, b.id)
      assert.match(U.blockerMessage(blocked.unit_number, blocked.blocker), /active booking .*Cancel the booking first/)
      assert.ok(await live(u))
      // releasing the unit cancels the booking in the same step
      await db.query(`SELECT * FROM public.transition_inventory_status_atomic($1,'booked','available',$2,'Buyer withdrew')`, [u, actor])
      assert.equal((await one('SELECT status FROM public.bookings WHERE id=$1', [b.id])).status, 'cancelled')
      const r = await U.deleteUnit(org, u, actor)
      assert.equal(r.result, 'archived')
      assert.equal(await live(u), false, 'gone from every list')
      const row = await one('SELECT deleted_at, deleted_by FROM public.inventory_items_all WHERE id=$1', [u])
      assert.ok(row.deleted_at); assert.equal(row.deleted_by, actor)
      assert.equal((await one('SELECT inventory_id FROM public.bookings WHERE id=$1', [b.id])).inventory_id, u, 'the cancelled booking still points at its unit')
      const again = await unit('a-101 ')
      assert.ok(await live(again), 'the unit number can be used again')
      await assert.rejects(unit('A-101'), /duplicate|unique|already/i, 'but not twice among live units')
      const audit = await one(`SELECT action FROM public.org_audit_logs WHERE org_id=$1 AND target_id=$2`, [org, u])
      assert.equal(audit.action, 'inventory.archived')
    })

    await test('a unit that never had a booking is deleted outright; a hold or blocking stops it', async () => {
      const u = await unit('A-102')
      await db.query(`SELECT * FROM public.hold_unit_atomic($1,$2,$3)`, [u, lead, actor])
      const r = await U.deleteUnit(org, u, actor)
      assert.equal(r.result, 'blocked'); assert.equal(r.blocker.reason, 'active_hold')
      await db.query(`UPDATE public.unit_holds SET status='released', closed_at=now() WHERE inventory_id=$1 AND status='active'`, [u])
      await db.query(`UPDATE public.inventory_items SET status='available' WHERE id=$1`, [u])
      const ok = await U.deleteUnit(org, u, actor)
      assert.equal(ok.result, 'deleted')
      assert.equal(await one('SELECT 1 AS x FROM public.inventory_items_all WHERE id=$1', [u]), undefined)
      assert.equal((await one(`SELECT action FROM public.org_audit_logs WHERE org_id=$1 AND target_id=$2`, [org, u])).action, 'inventory.deleted')
      const sold = await unit('A-103'); await db.query(`UPDATE public.inventory_items SET status='sold' WHERE id=$1`, [sold])
      assert.equal((await U.deleteUnit(org, sold, actor)).blocker.reason, 'sold')
    })

    await test('bulk-deleting 10 units linked to a published plot map unlinks the shapes; the map and its shapes stay', async () => {
      const plots = (await one(`INSERT INTO public.projects (org_id, name, slug, category) VALUES ($1,'Plots',$2,'plotted_developments') RETURNING id`, [org, `pl-${RUN}`])).id
      const ids = []
      for (let i = 1; i <= 10; i++) ids.push((await one(`INSERT INTO public.inventory_items (org_id, project_id, unit_number, category, area_value, area_unit, plot_area, status)
        VALUES ($1,$2,$3,'plotted_developments',2400,'sqft',2400,'available') RETURNING id`, [org, plots, `P-${i}`])).id)
      await db.query(`INSERT INTO public.project_addons (org_id, project_id, addon, status) VALUES ($1,$2,'plot_maps','active')`, [org, plots])
      const layout = (await one(`INSERT INTO public.plot_layouts (org_id, project_id, name) VALUES ($1,$2,'Phase 1') RETURNING id`, [org, plots])).id
      // the older layout-link table too
      for (const [i, id] of ids.slice(0, 3).entries()) await db.query(`INSERT INTO public.plot_layout_links (layout_id, org_id, shape_key, unit_id) VALUES ($1,$2,$3,$4)`, [layout, org, `k${i}`, id])
      const doc = crypto.randomUUID(), ver = crypto.randomUUID()
      await db.query(`INSERT INTO public.plot_map_documents (id, org_id, project_id, layout_id, kind, file_name, byte_size, storage_path, status, sha256, page_count, pages)
        VALUES ($1,$2,$3,$4,'pdf','a.pdf',100,$5,'ready',$6,1,'[{"page":1,"width":842,"height":595,"rotate":0}]')`,
        [doc, org, plots, layout, `org/${org}/project/${plots}/documents/${doc}/original.pdf`, 'a'.repeat(64)])
      await db.query(`INSERT INTO public.plot_map_versions (id, org_id, project_id, layout_id, document_id, version_no, page, render_status, image_width, image_height, image_path, thumb_path)
        VALUES ($1,$2,$3,$4,$5,1,1,'ready',4096,2894,$6,$7)`,
        [ver, org, plots, layout, doc, `org/${org}/project/${plots}/versions/${ver}/page.png`, `org/${org}/project/${plots}/versions/${ver}/thumb.png`])
      for (let i = 0; i < 10; i++) {
        await db.query(`INSERT INTO public.plot_map_shapes (org_id, project_id, version_id, label, points, unit_id, linked_at, linked_by) VALUES ($1,$2,$3,$4,$5,$6,now(),$7)`,
          [org, plots, ver, `P-${i + 1}`, JSON.stringify(sq(i * 0.06, 0)), ids[i], actor])
      }
      await db.query(`UPDATE public.plot_map_versions SET status='published' WHERE id=$1`, [ver])
      // a published map is frozen for ordinary edits…
      await assert.rejects(db.query(`UPDATE public.plot_map_shapes SET label='Z' WHERE version_id=$1 AND label='P-1'`, [ver]), /only a draft/)
      await assert.rejects(db.query(`UPDATE public.plot_map_shapes SET unit_id=NULL, linked_at=NULL WHERE version_id=$1 AND label='P-1'`, [ver]), /only a draft/, 'a live unit cannot be unlinked by hand')
      // one unit has a past booking (archived path), the rest are deleted outright
      await db.query(`SELECT * FROM public.book_unit_atomic($1,$2,$3,100)`, [ids[9], lead, actor])
      await db.query(`SELECT * FROM public.transition_inventory_status_atomic($1,'booked','available',$2,'x')`, [ids[9], actor])
      const r = await U.bulkDeleteUnits(org, ids, actor)
      assert.deepEqual(r.skipped, [])
      assert.equal(r.deleted, 9); assert.equal(r.archived, 1)
      assert.equal(r.unlinkedShapes, 13, '10 map shapes and 3 layout links')
      const shapes = (await db.query('SELECT label, unit_id, linked_at FROM public.plot_map_shapes WHERE version_id=$1 ORDER BY label', [ver])).rows
      assert.equal(shapes.length, 10, 'every shape stays on the map')
      assert.ok(shapes.every((s) => s.unit_id === null && s.linked_at === null), 'all unlinked')
      assert.equal((await one('SELECT status FROM public.plot_map_versions WHERE id=$1', [ver])).status, 'published')
      assert.equal(Number((await one('SELECT count(*) n FROM public.plot_layout_links WHERE layout_id=$1', [layout])).n), 0)
      // still frozen afterwards
      await assert.rejects(db.query(`UPDATE public.plot_map_shapes SET label='Z' WHERE version_id=$1 AND label='P-1'`, [ver]), /only a draft/)
    })

    await test('another workspace can neither delete nor edit these units', async () => {
      const u = await unit('A-201')
      assert.equal((await U.deleteUnit(other, u, actor)).result, 'not_found')
      const bulk = await U.bulkDeleteUnits(other, [u], actor)
      assert.equal(bulk.deleted + bulk.archived, 0); assert.equal(bulk.skipped.length, 1)
      const ed = await U.bulkEditUnits(other, [u], { bhk_config: '9BHK' })
      assert.equal(ed.updated, 0); assert.equal(ed.skipped.length, 1)
      assert.ok(await live(u))
      assert.equal((await one('SELECT bhk_config FROM public.inventory_items WHERE id=$1', [u])).bhk_config, '2BHK')
    })

    await test('bulk edit: type changes apply; a category change outside a mixed-use project is skipped with the reason', async () => {
      const a = await unit('A-301'), b = await unit('A-302')
      const r = await U.bulkEditUnits(org, [a, b], { bhk_config: '3BHK' })
      assert.equal(r.updated, 2)
      assert.equal((await one('SELECT bhk_config FROM public.inventory_items WHERE id=$1', [a])).bhk_config, '3BHK')
      const c = await U.bulkEditUnits(org, [a], { category: 'commercial_sale' })
      assert.equal(c.updated, 0); assert.match(c.skipped[0].message, /not mixed-use/)
      const mixed = (await one(`INSERT INTO public.projects (org_id, name, slug, category) VALUES ($1,'Mix',$2,'mixed_use') RETURNING id`, [org, `mx-${RUN}`])).id
      const m = await unit('M-1', mixed)
      const ok = await U.bulkEditUnits(org, [m], { category: 'commercial_sale', commercial_asset_type: 'Office' })
      assert.equal(ok.updated, 1)
      assert.deepEqual({ ...(await one('SELECT category, commercial_asset_type FROM public.inventory_items WHERE id=$1', [m])) }, { category: 'commercial_sale', commercial_asset_type: 'Office' })
    })

    await test('bulk edit: facing is set on the ticked units only, can be cleared, and never crosses workspaces', async () => {
      const a = await unit('F-1'), b = await unit('F-2'), c = await unit('F-3')
      const r = await U.bulkEditUnits(org, [a, b], { facing: 'West' })
      assert.equal(r.updated, 2)
      const f = async (id) => (await one('SELECT facing FROM public.inventory_items WHERE id=$1', [id])).facing
      assert.equal(await f(a), 'West'); assert.equal(await f(b), 'West'); assert.notEqual(await f(c), 'West')
      assert.equal((await U.bulkEditUnits(org, [b], { facing: null })).updated, 1)
      assert.equal(await f(b), null)
      const x = await U.bulkEditUnits(other, [a], { facing: 'North' })
      assert.equal(x.updated, 0); assert.equal(await f(a), 'West')
    })

    await test('the delete functions run only on the server', async () => {
      for (const role of ['anon', 'authenticated']) {
        for (const fn of ['delete_inventory_unit(uuid,uuid,uuid)', 'inventory_unit_delete_blocker(uuid)']) {
          assert.equal((await one(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS ok`, [role, `public.${fn}`])).ok, false, `${role} ${fn}`)
        }
      }
      const v = await one(`SELECT reloptions FROM pg_class WHERE oid='public.inventory_items'::regclass`)
      assert.ok(String(v.reloptions).includes('security_invoker=true'), 'the live-units view keeps row-level security')
    })
  } finally {
    await service.auth.admin.deleteUser(au.user.id).catch(() => {})
    await db.end()
  }
  console.log(`\nP78 deleting units: ${passed} checks passed.`)
}
main().catch((e) => { console.error(e); process.exit(1) })
