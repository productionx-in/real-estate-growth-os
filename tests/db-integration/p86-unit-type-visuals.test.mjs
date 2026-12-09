// tests/db-integration/p86-unit-type-visuals.test.mjs — Virtual Sales Gallery B2, against a real database (migration 20260143):
// the three typology tables are server-only, packs/floors/rooms cannot cross workspaces, a unit can only point at a pack of
// its own project, the server layer never reads or changes another workspace's packs, and deleting a pack clears its units.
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
  const { createServiceClient } = await jiti.import(path.join(root, 'lib/supabase/server.ts'))
  const T = await jiti.import(path.join(root, 'lib/plots/typology-server.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (sql, args) => (await c.query(sql, args)).rows[0]
  console.log('P86 — UNIT TYPE VISUALS (server-only tables, tenant guards, unit assignment)')

  const org = async (tag) => (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Typology ${tag} ${RUN}`, `p86${tag}-${RUN}`])).id
  const orgA = await org('a'), orgB = await org('b')
  const project = async (o, slug) => (await one(`INSERT INTO public.projects (org_id, name, slug, category) VALUES ($1,$2,$3,'apartments') RETURNING id`, [o, `Tower ${slug}`, `${slug}-${RUN}`])).id
  const pA = await project(orgA, 'ta'), pA2 = await project(orgA, 'ta2'), pB = await project(orgB, 'tb')
  const unit = async (o, p, n) => (await one(`INSERT INTO public.inventory_items (org_id, project_id, unit_number, category, area_value) VALUES ($1,$2,$3,'apartments',1200) RETURNING id`, [o, p, n])).id
  const uA1 = await unit(orgA, pA, 'A-101'), uA2 = await unit(orgA, pA, 'A-102'), uOther = await unit(orgA, pA2, 'Z-1'), uB = await unit(orgB, pB, 'B-101')
  const { data: au, error: auErr } = await sdb.auth.admin.createUser({ email: `p86-${RUN}@repx-mail-check.com`, password: `Pw-${RUN}-Xy9!long`, email_confirm: true, user_metadata: { full_name: 'Typology tester' } })
  if (auErr) throw auErr
  const authId = au.user.id
  const prof = (await one('SELECT id FROM public.profiles WHERE auth_user_id = $1', [authId]) ?? await one('INSERT INTO public.profiles (auth_user_id, full_name) VALUES ($1, $2) RETURNING id', [authId, 'Typology tester'])).id
  let pack, floor

  try {
    await test('the tables are server-only: anon and authenticated hold no privilege, RLS is on', async () => {
      for (const tbl of ['unit_type_visuals', 'unit_type_floors', 'unit_type_rooms']) {
        for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
          assert.equal((await one(`SELECT has_table_privilege($1, $2, $3) p`, [role, `public.${tbl}`, priv])).p, false, `${tbl} ${role} ${priv}`)
        }
        assert.equal((await one(`SELECT relrowsecurity r FROM pg_class WHERE oid = $1::regclass`, [`public.${tbl}`])).r, true)
      }
      assert.equal((await one(`SELECT has_function_privilege('anon', 'public.guard_unit_type_visuals()', 'EXECUTE') p`)).p, false)
    })

    await test('a pack is created in its own project; a duplicate name is refused; another workspace cannot see it', async () => {
      const r = await T.createPack(sdb, { orgId: orgA, projectId: pA, profileId: prof, name: '  3 BHK · Type A ' })
      assert.equal(r.ok, true); pack = r.id
      assert.equal((await T.createPack(sdb, { orgId: orgA, projectId: pA, profileId: prof, name: '3 bhk · type a' })).ok, false)
      assert.equal((await T.listPacks(sdb, orgB, pB)).length, 0)
      assert.equal((await T.listPacks(sdb, orgB, pA)).length, 0, 'workspace B reading A’s project finds nothing')
      const a = await T.listPacks(sdb, orgA, pA)
      assert.equal(a.length, 1); assert.equal(a[0].name, '3 BHK · Type A')
    })

    await test('a pack cannot be created in another workspace’s project (database refuses a cross-tenant row)', async () => {
      assert.equal((await T.createPack(sdb, { orgId: orgA, projectId: pB, profileId: prof, name: 'Sneaky' })).ok, false)
      await assert.rejects(() => c.query(`INSERT INTO public.unit_type_visuals (org_id, project_id, name) VALUES ($1,$2,'X')`, [orgA, pB]), /not in this workspace/)
      await assert.rejects(() => c.query(`UPDATE public.unit_type_visuals SET project_id = $1 WHERE id = $2`, [pA2, pack]), /cannot move/)
    })

    await test('floors: limits and uniqueness hold; floors of another workspace’s pack are refused', async () => {
      const f = await T.addFloor(sdb, { orgId: orgA, projectId: pA, profileId: prof, visualId: pack, label: 'Ground' })
      assert.equal(f.ok, true); floor = f.id
      assert.equal((await T.addFloor(sdb, { orgId: orgA, projectId: pA, profileId: prof, visualId: pack, label: 'ground' })).ok, false)
      assert.equal((await T.addFloor(sdb, { orgId: orgB, projectId: pB, profileId: prof, visualId: pack, label: 'First' })).ok, false, 'workspace B cannot add a floor to A’s pack')
      await assert.rejects(() => c.query(`INSERT INTO public.unit_type_floors (org_id, visual_id, label) VALUES ($1,$2,'Hack')`, [orgB, pack]), /not in this workspace/)
      for (const l of ['First', 'Terrace', 'Roof', 'Basement', 'Lift']) await T.addFloor(sdb, { orgId: orgA, projectId: pA, profileId: prof, visualId: pack, label: l })
      assert.equal((await T.addFloor(sdb, { orgId: orgA, projectId: pA, profileId: prof, visualId: pack, label: 'Extra' })).ok, false, 'at most 6 floors')
    })

    await test('rooms are saved, normalised and replaced; another workspace cannot write them; bad areas are refused', async () => {
      const ok = await T.setRooms(sdb, { orgId: orgA, projectId: pA, visualId: pack, floorId: floor, rooms: [{ name: ' Master Bedroom ', dimensions: '12x14', areaSqft: 168, pin: { x: 0.4, y: 0.6 } }, { name: 'Kitchen', areaSqft: 80 }] })
      assert.equal(ok.ok, true)
      let p = (await T.listPacks(sdb, orgA, pA))[0].floors[0]
      assert.deepEqual(p.rooms.map((r) => r.name), ['Master Bedroom', 'Kitchen'])
      assert.deepEqual(p.rooms[0].pin, { x: 0.4, y: 0.6 })
      assert.equal((await T.setRooms(sdb, { orgId: orgB, projectId: pB, visualId: pack, floorId: floor, rooms: [{ name: 'Hack' }] })).ok, false)
      assert.equal((await T.setRooms(sdb, { orgId: orgA, projectId: pA, visualId: pack, floorId: floor, rooms: [{ name: 'Bad', areaSqft: -1 }] })).ok, false)
      await T.setRooms(sdb, { orgId: orgA, projectId: pA, visualId: pack, floorId: floor, rooms: [{ name: 'Hall' }] })
      p = (await T.listPacks(sdb, orgA, pA))[0].floors[0]
      assert.deepEqual(p.rooms.map((r) => r.name), ['Hall'], 'the list is replaced, not appended')
      await assert.rejects(() => c.query(`INSERT INTO public.unit_type_rooms (org_id, floor_id, name) VALUES ($1,$2,'X')`, [orgB, floor]), /not in this workspace/)
    })

    await test('units: only this project’s live units can be assigned; a pack of another project is refused by the database', async () => {
      const r = await T.assignUnits(sdb, { orgId: orgA, projectId: pA, profileId: prof, visualId: pack, unitIds: [uA1, uA2, uOther, uB] })
      assert.equal(r.ok, true); assert.equal(r.updated, 2, 'the other project’s and the other workspace’s units are untouched')
      assert.equal((await one(`SELECT visual_type_id v FROM public.inventory_items WHERE id = $1`, [uOther])).v, null)
      assert.equal((await one(`SELECT visual_type_id v FROM public.inventory_items WHERE id = $1`, [uB])).v, null)
      assert.equal((await T.listPacks(sdb, orgA, pA))[0].unitCount, 2)
      await assert.rejects(() => c.query(`UPDATE public.inventory_items_all SET visual_type_id = $1 WHERE id = $2`, [pack, uOther]), /another project/)
      assert.equal((await T.assignUnits(sdb, { orgId: orgB, projectId: pB, profileId: prof, visualId: pack, unitIds: [uB] })).ok, false, 'workspace B cannot use A’s pack')
      const cleared = await T.assignUnits(sdb, { orgId: orgA, projectId: pA, profileId: prof, visualId: null, unitIds: [uA2] })
      assert.equal(cleared.updated, 1)
    })

    await test('another workspace cannot delete the pack; deleting it removes floors and rooms and clears the units', async () => {
      assert.equal((await T.deletePack(sdb, { orgId: orgB, projectId: pB, profileId: prof, visualId: pack })).ok, false)
      assert.equal((await T.listPacks(sdb, orgA, pA)).length, 1)
      assert.equal((await T.deletePack(sdb, { orgId: orgA, projectId: pA, profileId: prof, visualId: pack })).ok, true)
      assert.equal((await one(`SELECT count(*)::int n FROM public.unit_type_floors WHERE visual_id = $1`, [pack])).n, 0)
      assert.equal((await one(`SELECT count(*)::int n FROM public.unit_type_rooms WHERE floor_id = $1`, [floor])).n, 0)
      assert.equal((await one(`SELECT visual_type_id v FROM public.inventory_items WHERE id = $1`, [uA1])).v, null)
    })
  } finally {
    await c.query('DELETE FROM public.organisations WHERE id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.query('DELETE FROM auth.users WHERE id = $1', [authId]).catch(() => {})
    await c.end()
  }
  console.log(`\nP86 unit type visuals: ${passed} checks passed.`)
}
main().catch((e) => { console.error(e); process.exit(1) })
