// tests/db-integration/p87-gallery-tour.test.mjs — Virtual Sales Gallery B3, against a real database (migration 20260144):
// the scene table is server-only, a scene cannot cross workspaces or move, the server layer never reads or changes another
// workspace's tour, publishing needs a scene, and removing a scene deletes its row.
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
  const T = await jiti.import(path.join(root, 'lib/plots/tour-server.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (sql, args) => (await c.query(sql, args)).rows[0]
  console.log('P87 — GALLERY TOUR (server-only table, tenant guard, publish switch)')

  const org = async (tag) => (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Tour ${tag} ${RUN}`, `p87${tag}-${RUN}`])).id
  const orgA = await org('a'), orgB = await org('b')
  const project = async (o, slug) => (await one(`INSERT INTO public.projects (org_id, name, slug, category) VALUES ($1,$2,$3,'apartments') RETURNING id`, [o, `Tower ${slug}`, `${slug}-${RUN}`])).id
  const pA = await project(orgA, 'ta'), pB = await project(orgB, 'tb')
  const { data: au, error: auErr } = await sdb.auth.admin.createUser({ email: `p87-${RUN}@repx-mail-check.com`, password: `Pw-${RUN}-Xy9!long`, email_confirm: true, user_metadata: { full_name: 'Tour tester' } })
  if (auErr) throw auErr
  const authId = au.user.id
  const prof = (await one('SELECT id FROM public.profiles WHERE auth_user_id = $1', [authId]) ?? await one('INSERT INTO public.profiles (auth_user_id, full_name) VALUES ($1, $2) RETURNING id', [authId, 'Tour tester'])).id
  const path1 = (o, p, s) => `${o}/${p}/pano-${s}.webp`
  const scene = (o, p, s) => c.query(`INSERT INTO public.gallery_tour_scenes (org_id, project_id, name, pano_path, pano_mobile_path, width, height) VALUES ($1,$2,'Living room',$3,$4,4096,2048) RETURNING id`, [o, p, path1(o, p, s), path1(o, p, s + '-m')])
  let sceneId

  try {
    await test('the table is server-only: anon and authenticated hold no privilege, RLS is on', async () => {
      for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        assert.equal((await one(`SELECT has_table_privilege($1, 'public.gallery_tour_scenes', $2) p`, [role, priv])).p, false, `${role} ${priv}`)
      }
      assert.equal((await one(`SELECT relrowsecurity r FROM pg_class WHERE oid = 'public.gallery_tour_scenes'::regclass`)).r, true)
      assert.equal((await one(`SELECT has_function_privilege('anon', 'public.guard_gallery_tour_scenes()', 'EXECUTE') p`)).p, false)
    })

    await test('a scene must sit in its project’s own workspace and cannot move', async () => {
      sceneId = (await scene(orgA, pA, 'one')).rows[0].id
      await assert.rejects(() => scene(orgB, pA, 'x'), /not in this workspace/)
      await assert.rejects(() => c.query(`UPDATE public.gallery_tour_scenes SET org_id = $1, project_id = $2 WHERE id = $3`, [orgB, pB, sceneId]), /cannot move/)
    })

    await test('another workspace reads nothing; the tour is private until published; publishing needs a scene', async () => {
      const a = await T.getTour(sdb, orgA, pA)
      assert.equal(a.scenes.length, 1); assert.equal(a.isPublic, false)
      assert.equal((await T.getTour(sdb, orgB, pA)).scenes.length, 0, 'workspace B reading A’s project finds nothing')
      assert.equal((await T.setTourPublic(sdb, { orgId: orgB, projectId: pB, profileId: prof, published: true })).ok, false, 'no scenes → cannot publish')
      assert.equal((await T.setTourPublic(sdb, { orgId: orgA, projectId: pA, profileId: prof, published: true })).ok, true)
      assert.equal((await T.getTour(sdb, orgA, pA)).isPublic, true)
      assert.equal((await T.getTour(sdb, orgB, pB)).isPublic, false, 'publishing A does not touch B')
      assert.equal((await T.setTourPublic(sdb, { orgId: orgA, projectId: pA, profileId: prof, published: false })).ok, true)
    })

    await test('another workspace cannot remove the scene; the owner can; the width/height bounds are enforced', async () => {
      assert.equal((await T.removeScene(sdb, { orgId: orgB, projectId: pB, profileId: prof, sceneId })).ok, false)
      assert.equal((await T.getTour(sdb, orgA, pA)).scenes.length, 1)
      await assert.rejects(() => c.query(`INSERT INTO public.gallery_tour_scenes (org_id, project_id, name, pano_path, pano_mobile_path, width, height) VALUES ($1,$2,'Bad',$3,$4,9000,2048)`, [orgA, pA, path1(orgA, pA, 'b'), path1(orgA, pA, 'bm')]), /check/i)
      assert.equal((await T.removeScene(sdb, { orgId: orgA, projectId: pA, profileId: prof, sceneId })).ok, true)
      assert.equal((await T.getTour(sdb, orgA, pA)).scenes.length, 0)
    })
  } finally {
    await c.query('DELETE FROM public.organisations WHERE id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.query('DELETE FROM auth.users WHERE id = $1', [authId]).catch(() => {})
    await c.end()
  }
  console.log(`\nP87 gallery tour: ${passed} checks passed.`)
}
main().catch((e) => { console.error(e); process.exit(1) })
