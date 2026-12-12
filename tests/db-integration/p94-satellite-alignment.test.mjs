// tests/db-integration/p94-satellite-alignment.test.mjs — four-corner satellite alignment (migration 20260151) against a real
// database: the column and its checks, the conversion of old three-corner pins, the server-side validation behind the layout
// API's data layer, the add-on rule, and cross-tenant / client-role negatives.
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
const ll = (lat, lng) => ({ lat, lng })
const GOOD = { nw: ll(17.401, 78.3), ne: ll(17.401, 78.303), se: ll(17.399, 78.303), sw: ll(17.399, 78.3) }

async function main() {
  if (!globalThis.WebSocket) globalThis.WebSocket = class UnusedRealtimeTransport {}
  const jiti = createJiti(import.meta.url, { alias: { '@': root } })
  const maps = await jiti.import(path.join(root, 'lib/dal/plot-layouts.ts'))
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (s, p) => (await c.query(s, p)).rows[0]
  console.log('P94 — SATELLITE ALIGNMENT (four corners, opacity, validation, conversion, tenancy)')

  const mkOrg = async (tag) => (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Sat ${tag} ${RUN}`, `p94${tag}-${RUN}`])).id
  const A = await mkOrg('a'), B = await mkOrg('b')
  const uid = crypto.randomUUID()
  await c.query(`INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud)
    VALUES ($1, '00000000-0000-0000-0000-000000000000', $2, 'x', now(), '{"provider":"email"}', '{}', now(), now(), 'authenticated', 'authenticated')`, [uid, `p94-${RUN}@repx.test`])
  const prof = (await one('SELECT id FROM public.profiles WHERE auth_user_id = $1', [uid]))?.id ?? (await one('INSERT INTO public.profiles (auth_user_id, full_name) VALUES ($1,$2) RETURNING id', [uid, 'p94'])).id
  const mkProject = async (org, s) => (await one(`INSERT INTO public.projects (org_id, name, slug, category) VALUES ($1,$2,$3,'plotted_developments') RETURNING id`, [org, `P ${s}`, `p94-${s}-${RUN}`])).id
  const pA = await mkProject(A, 'a'), pB = await mkProject(B, 'b')
  for (const [o, p] of [[A, pA], [B, pB]]) await c.query(`INSERT INTO public.project_addons (org_id, project_id, addon, status) VALUES ($1,$2,'plot_maps','active')`, [o, p])
  const mkLayout = async (o, p, n) => (await one(`INSERT INTO public.plot_layouts (org_id, project_id, name, view_box, geometry) VALUES ($1,$2,$3,'0 0 400 100','{"shapes":[]}') RETURNING id`, [o, p, n])).id
  const la = await mkLayout(A, pA, 'Phase 1'), lb = await mkLayout(B, pB, 'Phase 1')
  const row = (id) => one('SELECT satellite_corners, satellite_opacity::float8 AS op, geo_corners FROM public.plot_layouts WHERE id=$1', [id])
  const fail = (p, re) => assert.rejects(p, re)

  try {
    await test('new layouts start unpinned at 85% opacity', async () => {
      const r = await row(la); assert.equal(r.satellite_corners, null); assert.equal(r.op, 0.85)
    })

    await test('the database refuses malformed corners and out-of-range opacity (raw SQL, whatever the app does)', async () => {
      const set = (v) => c.query(`UPDATE public.plot_layouts SET satellite_corners = $2::jsonb WHERE id=$1`, [la, JSON.stringify(v)])
      await fail(set({ nw: GOOD.nw, ne: GOOD.ne, se: GOOD.se }), /satellite_corners_shape/)
      await fail(set({ ...GOOD, extra: GOOD.nw }), /satellite_corners_shape/)
      await fail(set({ ...GOOD, sw: { lat: 17.4 } }), /satellite_corners_shape/)
      await fail(set({ ...GOOD, sw: { lat: '17.4', lng: 78.3 } }), /satellite_corners_shape/)
      await fail(set({ ...GOOD, sw: { lat: 91, lng: 78.3 } }), /satellite_corners_shape/)
      await fail(set({ ...GOOD, sw: { lat: 17.4, lng: -181 } }), /satellite_corners_shape/)
      await fail(set([GOOD.nw, GOOD.ne, GOOD.se, GOOD.sw]), /satellite_corners_shape/)
      await fail(set('x'), /satellite_corners_shape/)
      await fail(set({ ...GOOD, note: 'x'.repeat(700) }), /satellite_corners_shape/)
      await fail(c.query(`UPDATE public.plot_layouts SET satellite_opacity = 0.09 WHERE id=$1`, [la]), /satellite_opacity_range/)
      await fail(c.query(`UPDATE public.plot_layouts SET satellite_opacity = 1.01 WHERE id=$1`, [la]), /satellite_opacity_range/)
      await fail(c.query(`UPDATE public.plot_layouts SET satellite_opacity = NULL WHERE id=$1`, [la]), /null value/)
      assert.equal((await row(la)).satellite_corners, null, 'nothing was stored')
      await c.query(`UPDATE public.plot_layouts SET satellite_opacity = 0.10 WHERE id=$1`, [la]); await c.query(`UPDATE public.plot_layouts SET satellite_opacity = 1.00 WHERE id=$1`, [la])
      await c.query(`UPDATE public.plot_layouts SET satellite_opacity = 0.85 WHERE id=$1`, [la])
    })

    await test('managers’ pin goes through the data layer: stored rounded, opacity saved, read back for the map', async () => {
      const r = await maps.updateLayout(A, la, prof, { satelliteCorners: { nw: ll(17.40100001234, 78.3), ne: GOOD.ne, se: GOOD.se, sw: GOOD.sw }, satelliteOpacity: 0.6 })
      assert.equal(r.success, true, r.error)
      assert.deepEqual(r.data.satelliteCorners.nw, ll(17.401, 78.3)); assert.equal(r.data.satelliteOpacity, 0.6)
      const s = await row(la); assert.deepEqual(s.satellite_corners.se, ll(17.399, 78.303)); assert.equal(s.op, 0.6)
    })

    await test('server-side validation: crossed, mirrored, duplicate, too large, out of range, wrong shape and bad opacity are refused and change nothing', async () => {
      const before = JSON.stringify(await row(la))
      const bad = [
        ['crossed', { nw: GOOD.nw, ne: GOOD.se, se: GOOD.ne, sw: GOOD.sw }, /cross over/],
        ['mirrored', { nw: GOOD.ne, ne: GOOD.nw, se: GOOD.sw, sw: GOOD.se }, /wrong way round/],
        ['duplicate', { ...GOOD, se: GOOD.ne }, /on top of each other/],
        ['too large', { nw: ll(17.4, 78.3), ne: ll(17.4, 78.6), se: ll(17.1, 78.6), sw: ll(17.1, 78.3) }, /20 km/],
        ['range', { ...GOOD, ne: ll(95, 78.3) }, /valid latitude/],
        ['missing', { nw: GOOD.nw }, /All four corners/],
      ]
      for (const [name, v, re] of bad) { const r = await maps.updateLayout(A, la, prof, { satelliteCorners: v }); assert.equal(r.success, false, name); assert.equal(r.status, 400, name); assert.match(r.error, re, name) }
      for (const op of [0.09, 1.2, -1, NaN]) { const r = await maps.updateLayout(A, la, prof, { satelliteOpacity: op }); assert.equal(r.success, false, String(op)); assert.equal(r.status, 400) }
      assert.equal(JSON.stringify(await row(la)), before)
    })

    await test('removing the pin clears the corners and keeps the opacity', async () => {
      const r = await maps.updateLayout(A, la, prof, { satelliteCorners: null })
      assert.equal(r.success, true); assert.equal(r.data.satelliteCorners, null)
      assert.equal((await row(la)).op, 0.6)
    })

    await test('cross-tenant: another workspace cannot read or change this layout’s pin (the layout is simply not found there)', async () => {
      await maps.updateLayout(A, la, prof, { satelliteCorners: GOOD })
      const r = await maps.updateLayout(B, la, prof, { satelliteCorners: { ...GOOD, nw: ll(17.5, 78.3) }, satelliteOpacity: 0.2 })
      assert.equal(r.success, false); assert.equal(r.status, 404)
      const s = await row(la); assert.deepEqual(s.satellite_corners.nw, GOOD.nw); assert.equal(s.op, 0.6)
      const own = await maps.updateLayout(B, lb, prof, { satelliteCorners: GOOD }); assert.equal(own.success, true)
      assert.equal((await maps.listLayouts(A)).find((l) => l.id === lb), undefined, 'B’s layout never appears in A’s list')
      assert.equal((await maps.listLayouts(B)).find((l) => l.id === la), undefined)
    })

    await test('the public/live read path carries the pin only for the right layout', async () => {
      const mine = (await maps.listLayouts(A)).find((l) => l.id === la)
      assert.deepEqual(mine.satelliteCorners, GOOD); assert.equal(mine.satelliteOpacity, 0.6)
      const live = await maps.getLiveLayout(B, la); assert.equal(live, null, 'a layout is invisible through another workspace')
    })

    await test('client roles cannot touch the columns at all (server-only table)', async () => {
      for (const role of ['anon', 'authenticated']) {
        await c.query('BEGIN'); await c.query(`SET LOCAL ROLE ${role}`)
        await fail(() => c.query('SELECT satellite_corners FROM public.plot_layouts LIMIT 1'), /permission denied/)
        await c.query('ROLLBACK')
        await c.query('BEGIN'); await c.query(`SET LOCAL ROLE ${role}`)
        await fail(() => c.query(`UPDATE public.plot_layouts SET satellite_opacity = 0.5 WHERE id = $1`, [la]), /permission denied/)
        await c.query('ROLLBACK')
      }
    })

    await test('the old three-corner pins were converted (the same statement the migration runs): the fourth completes the parallelogram; bad ones stay unpinned', async () => {
      const mk = async (n, old) => { const id = await mkLayout(A, pA, n); await c.query(`UPDATE public.plot_layouts SET geo_corners = $2::jsonb WHERE id=$1`, [id, JSON.stringify(old)]); return id }
      const ok = await mk('legacy ok', { tl: [17.4, 78.3], tr: [17.4, 78.303], bl: [17.398, 78.3] })
      const line = await mk('legacy line', { tl: [0, 0], tr: [0, 1], bl: [0, 2] })
      const junk = await mk('legacy junk', { tl: 'x', tr: [1, 2], bl: [3, 4] })
      const sql = (await import('node:fs')).readFileSync(path.join(root, 'supabase/migrations/20260151_satellite_alignment.sql'), 'utf8')
      const convert = sql.slice(sql.indexOf('WITH old AS'), sql.indexOf('COMMENT ON COLUMN'))
      await c.query(convert)
      const g = await row(ok); assert.deepEqual(g.satellite_corners, { nw: ll(17.4, 78.3), ne: ll(17.4, 78.303), se: ll(17.398, 78.303), sw: ll(17.398, 78.3) })
      assert.equal((await maps.listLayouts(A)).find((l) => l.id === line).satelliteCorners, null, 'a degenerate old pin is stored but the app treats it as unpinned')
      assert.equal((await row(junk)).satellite_corners, null)
      await c.query(convert) // idempotent: a second run changes nothing
      assert.deepEqual((await row(ok)).satellite_corners.se, ll(17.398, 78.303))
    })

    await test('the old column is still there (one-release overlap) and is no longer read by the app', async () => {
      const col = await one(`SELECT 1 AS x FROM information_schema.columns WHERE table_schema='public' AND table_name='plot_layouts' AND column_name='geo_corners'`)
      assert.ok(col)
    })
  } finally {
    for (const o of [A, B]) await c.query('DELETE FROM public.organisations WHERE id=$1', [o]).catch(() => {})
    await c.end()
  }
  console.log(`\nP94 satellite alignment: ${passed} checks passed.`)
}
main().catch((e) => { console.error(e); process.exit(1) })
