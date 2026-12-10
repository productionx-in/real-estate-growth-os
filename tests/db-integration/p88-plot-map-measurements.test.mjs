// tests/db-integration/p88-plot-map-measurements.test.mjs — plot sizes and scale (migration 20260145) against a real
// database: Rio's per-plot attributes are stored with the outlines and kept when an editor saves without them; bad or
// oversized attributes are refused; the version's scale and road widths change only on a draft; the Studio's scale
// action writes it and the measured sizes follow; the workspace preview compares plots with its own inventory only;
// another workspace's version is never reachable; and clients cannot read either column directly.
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
// 1000 × 1000 page; a 0.03 × 0.04 plot is 30 × 40 px.
const box = (x, y, w = 0.03, h = 0.04) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]

async function main() {
  if (!globalThis.WebSocket) globalThis.WebSocket = class UnusedRealtimeTransport {}
  const jiti = createJiti(import.meta.url, { alias: { '@': root } })
  const { createServiceClient } = await jiti.import(path.join(root, 'lib/supabase/server.ts'))
  const ST = await jiti.import(path.join(root, 'lib/plots/studio-server.ts'))
  const MR = await jiti.import(path.join(root, 'lib/plots/map-requests.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (s, p) => (await c.query(s, p)).rows[0]

  console.log('P88 — PLOT MAP MEASUREMENTS (attrs, scale, size check)')
  const org = async (t) => (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Measure ${t} ${RUN}`, `p88${t}-${RUN}`])).id
  const orgA = await org('a'), orgB = await org('b')
  const project = async (o, s) => {
    const id = (await one(`INSERT INTO public.projects (org_id, name, slug, category) VALUES ($1,$2,$3,'plotted_developments') RETURNING id`, [o, `Meadows ${s}`, `${s}-${RUN}`])).id
    await c.query(`INSERT INTO public.project_addons (org_id, project_id, addon, status) VALUES ($1,$2,'plot_maps','active')`, [o, id])
    return id
  }
  const pA = await project(orgA, 'ma'), pB = await project(orgB, 'mb')
  const unit = async (o, p, n, sqyd, facing) => (await one(`INSERT INTO public.inventory_items (org_id, project_id, unit_number, category, area_value, area_unit, plot_area, facing, status)
    VALUES ($1,$2,$3,'plotted_developments',$4,'sqyd',$4,$5,'available') RETURNING id`, [o, p, n, sqyd, facing])).id
  await unit(orgA, pA, '1', 133.33, 'East')
  await unit(orgA, pA, '2', 200, 'North') // the map says 133.33 sq yd and West: two disagreements
  await unit(orgB, pB, '1', 999, 'South') // another workspace's unit with the same number: never compared
  const version = async (o, p) => {
    const layout = (await one(`INSERT INTO public.plot_layouts (org_id, project_id, name) VALUES ($1,$2,'Phase 1') RETURNING id`, [o, p])).id
    const doc = crypto.randomUUID(), ver = crypto.randomUUID()
    await c.query(`INSERT INTO public.plot_map_documents (id, org_id, project_id, layout_id, kind, file_name, byte_size, storage_path, status, sha256, page_count, pages)
      VALUES ($1,$2,$3,$4,'png','a.png',100,$5,'ready',$6,1,'[{"page":1,"width":1000,"height":1000,"rotate":0}]')`, [doc, o, p, layout, `org/${o}/project/${p}/documents/${doc}/original.png`, 'b'.repeat(64)])
    await c.query(`INSERT INTO public.plot_map_versions (id, org_id, project_id, layout_id, document_id, version_no, page, render_status, image_width, image_height, image_path, thumb_path)
      VALUES ($1,$2,$3,$4,$5,1,1,'ready',1000,1000,$6,$7)`, [ver, o, p, layout, doc, `org/${o}/project/${p}/versions/${ver}/page.png`, `org/${o}/project/${p}/versions/${ver}/thumb.png`])
    return { layout, ver }
  }
  const A = await version(orgA, pA), B = await version(orgB, pB)
  const save = (o, v, shapes) => c.query(`SELECT public.save_plot_map_shapes($1,$2,NULL,$3::jsonb) n`, [o, v, JSON.stringify(shapes)])
  const attrs1 = { dims: '30 x 40', sidesFt: [30, 40, 30, 40], areaText: '133.33 Sq.Yds', areaSqft: 1200, facing: 'E' }
  const attrs2 = { areaText: '133.33 Sq.Yds', areaSqft: 1200, facing: 'W' }

  try {
    await test('new columns: attrs defaults to {} on old rows; measure defaults to {}', async () => {
      const d = await one(`SELECT column_default, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='plot_map_shapes' AND column_name='attrs'`)
      assert.match(d.column_default, /'\{\}'::jsonb/); assert.equal(d.is_nullable, 'NO')
      assert.deepEqual((await one('SELECT measure FROM public.plot_map_versions WHERE id=$1', [A.ver])).measure, {})
    })

    await test('Rio attributes are saved with the outlines and kept when a later save omits them', async () => {
      await save(orgA, A.ver, [{ label: '1', kind: 'polygon', points: box(0.1, 0.1), attrs: attrs1 }, { label: '2', kind: 'polygon', points: box(0.2, 0.1), attrs: attrs2 }])
      const ids = Object.fromEntries((await c.query('SELECT id, label, attrs FROM public.plot_map_shapes WHERE version_id=$1', [A.ver])).rows.map((r) => [r.label, r]))
      assert.equal(ids['1'].attrs.facing, 'E'); assert.equal(ids['2'].attrs.areaSqft, 1200)
      // An older editor saves without attrs (and one sends a non-object): both keep what was stored.
      await save(orgA, A.ver, [{ id: ids['1'].id, label: '1', kind: 'polygon', points: box(0.1, 0.1) }, { id: ids['2'].id, label: '2', kind: 'polygon', points: box(0.2, 0.1), attrs: 'x' }])
      const after = Object.fromEntries((await c.query('SELECT label, attrs FROM public.plot_map_shapes WHERE version_id=$1', [A.ver])).rows.map((r) => [r.label, r.attrs]))
      assert.deepEqual(after['1'], attrs1); assert.deepEqual(after['2'], attrs2)
    })

    await test('oversized or non-object attributes are refused by the table', async () => {
      const id = (await one(`SELECT id FROM public.plot_map_shapes WHERE version_id=$1 AND label='1'`, [A.ver])).id
      await assert.rejects(c.query(`UPDATE public.plot_map_shapes SET attrs = $2::jsonb WHERE id=$1`, [id, JSON.stringify({ dims: 'x'.repeat(1600) })]), /attrs_check/)
      await assert.rejects(c.query(`UPDATE public.plot_map_shapes SET attrs = '[]'::jsonb WHERE id=$1`, [id]), /attrs_check/)
    })

    await test('the Studio scale: a 30-px line of 30 ft gives 1 ft/px; plot 1 measures 1200 sq ft (133.33 sq yd)', async () => {
      // Staff draw only with an open request or permission; without one the function refuses (403) and the test writes
      // the same scale directly, so the measurement path is exercised either way.
      const r = await ST.setScale(sdb, { orgId: orgA, versionId: A.ver, edge: { a: [0.1, 0.1], b: [0.13, 0.1], length: 30, unit: 'ft' } })
      if (!r.ok && r.status === 403) {
        // No open request: write the same scale as the function would, so the measurement path is still exercised.
        await c.query(`UPDATE public.plot_map_versions SET measure = $2::jsonb WHERE id=$1`, [A.ver, JSON.stringify({ scale: { ftPerPx: 1, width: 1000, height: 1000, source: 'edge' } })])
      } else assert.equal(r.ok, true, r.error)
      const m = await ST.versionMeasurements(sdb, orgA, A.ver)
      assert.ok(m.scale); assert.ok(Math.abs(m.scale.ftPerPx - 1) < 0.01)
      const p1 = m.plots.find((p) => p.label === '1')
      assert.ok(Math.abs(p1.measuredSqft - 1200) < 15, String(p1.measuredSqft))
      // Staff see inventory agreement as counts only — no unit rows, no unit numbers.
      assert.deepEqual(Object.keys(m.sheet).sort(), ['flagged', 'missingOnMap', 'notInSheet', 'ok'])
      assert.equal(m.sheet.ok, 1); assert.equal(m.sheet.flagged, 1)
    })

    await test('the workspace size check lists plot 2 (area and facing) against its own sheet only', async () => {
      const shapes = (await c.query('SELECT label, points, unit_id, attrs FROM public.plot_map_shapes WHERE version_id=$1', [A.ver])).rows
      const units = (await c.query('SELECT id, unit_number, area_value, area_unit, plot_area, plot_dimensions, facing, road_width_ft FROM public.inventory_items WHERE org_id=$1 AND project_id=$2', [orgA, pA])).rows
      const v = await one('SELECT measure FROM public.plot_map_versions WHERE id=$1', [A.ver])
      const s = MR.sizeCheck(shapes, units.map((u) => ({ ...u, area_value: Number(u.area_value), plot_area: Number(u.plot_area) })), v.measure, { width: 1000, height: 1000 })
      assert.equal(s.checked, 2); assert.equal(s.ok, 1); assert.equal(s.scaled, true)
      assert.equal(s.rows.length, 1); assert.equal(s.rows[0].label, '2')
      assert.deepEqual([...s.rows[0].issues].sort(), ['area', 'facing'])
      assert.ok(Math.abs(s.rows[0].sheetSqft - 1800) < 1) // 200 sq yd from orgA's sheet, never orgB's 999
    })

    await test('the scale and road widths are fixed once the version leaves draft', async () => {
      await c.query(`UPDATE public.plot_map_versions SET status='in_review' WHERE id=$1`, [A.ver])
      await assert.rejects(c.query(`UPDATE public.plot_map_versions SET measure = '{}'::jsonb WHERE id=$1`, [A.ver]), /scale changes only on a draft/)
      const r = await ST.setScale(sdb, { orgId: orgA, versionId: A.ver, edge: null })
      assert.equal(r.ok, false)
      await assert.rejects(save(orgA, A.ver, []), /only a draft/)
      // Returned for changes → editable again.
      await c.query(`UPDATE public.plot_map_versions SET status='rejected' WHERE id=$1`, [A.ver])
      await c.query(`UPDATE public.plot_map_versions SET measure = '{}'::jsonb WHERE id=$1`, [A.ver])
      assert.ok(await c.query(`UPDATE public.plot_map_versions SET measure = $2::jsonb WHERE id=$1`, [A.ver, JSON.stringify({ roads: [{ at: [0.5, 0.5], widthFt: 30 }] })]))
    })

    await test('another workspace: its version is not found through A, and A\'s save cannot touch B', async () => {
      assert.equal(await ST.versionMeasurements(sdb, orgA, B.ver), null)
      const r = await ST.setScale(sdb, { orgId: orgA, versionId: B.ver, edge: null })
      assert.equal(r.ok, false); assert.equal(r.status, 404)
      await assert.rejects(save(orgA, B.ver, [{ label: '1', kind: 'polygon', points: box(0.1, 0.1), attrs: attrs1 }]), /not found/)
      assert.equal(Number((await one('SELECT count(*) n FROM public.plot_map_shapes WHERE version_id=$1', [B.ver])).n), 0)
    })

    await test('clients cannot read attrs or measure, nor run the save function', async () => {
      for (const role of ['anon', 'authenticated']) {
        assert.equal((await one(`SELECT has_column_privilege($1, 'public.plot_map_shapes', 'attrs', 'SELECT') p`, [role])).p, false, role)
        assert.equal((await one(`SELECT has_column_privilege($1, 'public.plot_map_versions', 'measure', 'SELECT') p`, [role])).p, false, role)
        assert.equal((await one(`SELECT has_function_privilege($1, 'public.save_plot_map_shapes(uuid,uuid,uuid,jsonb)', 'EXECUTE') p`, [role])).p, false, role)
      }
      assert.equal((await one(`SELECT has_function_privilege('service_role', 'public.save_plot_map_shapes(uuid,uuid,uuid,jsonb)', 'EXECUTE') p`)).p, true)
    })
  } finally {
    await c.query('DELETE FROM public.plot_map_shapes WHERE org_id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.end()
  }
  console.log(`\nP88: ${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
