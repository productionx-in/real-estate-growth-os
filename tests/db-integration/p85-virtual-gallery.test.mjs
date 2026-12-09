// tests/db-integration/p85-virtual-gallery.test.mjs — Virtual Sales Gallery B1, against a real database (migration 20260142):
// the per-project switch and aerial reference are server-only (no anon / authenticated privilege), a row cannot point at
// another workspace's project, the aerial columns move together, storage paths are shaped, and the server layer reads and
// writes one workspace's settings without ever touching another's. The bucket is private.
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
  const S = await jiti.import(path.join(root, 'lib/plots/gallery-server.ts'))
  const G = await jiti.import(path.join(root, 'lib/plots/gallery.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (sql, args) => (await c.query(sql, args)).rows[0]
  console.log('P85 — VIRTUAL SALES GALLERY (switch, aerial reference, tenant guard, private bucket)')

  const org = async (tag) => (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Gallery ${tag} ${RUN}`, `p85${tag}-${RUN}`])).id
  const orgA = await org('a'), orgB = await org('b')
  const project = async (o, slug) => (await one(`INSERT INTO public.projects (org_id, name, slug, category) VALUES ($1,$2,$3,'plotted_developments') RETURNING id`, [o, `Vista ${slug}`, `${slug}-${RUN}`])).id
  const pA = await project(orgA, 'ga'), pB = await project(orgB, 'gb')
  const { data: au, error: auErr } = await sdb.auth.admin.createUser({ email: `p85-${RUN}@repx-mail-check.com`, password: `Pw-${RUN}-Xy9!long`, email_confirm: true, user_metadata: { full_name: 'Gallery tester' } })
  if (auErr) throw auErr
  const authId = au.user.id
  const prof = (await one('SELECT id FROM public.profiles WHERE auth_user_id = $1', [authId]) ?? await one('INSERT INTO public.profiles (auth_user_id, full_name) VALUES ($1, $2) RETURNING id', [authId, 'Gallery tester'])).id
  const names = (o, p, s) => G.aerialPaths(o, p, s)

  try {
    await test('the table is server-only: anon and authenticated hold no privilege, RLS is on', async () => {
      for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        assert.equal((await one(`SELECT has_table_privilege($1, 'public.project_gallery', $2) p`, [role, priv])).p, false, `${role} ${priv}`)
      }
      assert.equal((await one(`SELECT relrowsecurity r FROM pg_class WHERE oid = 'public.project_gallery'::regclass`)).r, true)
      assert.equal((await one(`SELECT has_function_privilege('anon', 'public.guard_project_gallery()', 'EXECUTE') p`)).p, false)
    })

    await test('the bucket is private with a size cap and image types only', async () => {
      const b = await one(`SELECT public, file_size_limit, allowed_mime_types FROM storage.buckets WHERE id = 'gallery-assets'`)
      assert.equal(b.public, false); assert.equal(Number(b.file_size_limit), G.GALLERY_LIMITS.uploadBytes)
      assert.deepEqual([...b.allowed_mime_types].sort(), ['image/jpeg', 'image/png', 'image/webp'])
    })

    await test('the switch is off by default, turns on per project, and one workspace never reads or changes another’s', async () => {
      assert.deepEqual(await S.getGallerySettings(sdb, orgA, pA), { enabled: false, aerial: null })
      assert.equal(S.galleryVisible(await S.getGallerySettings(sdb, orgA, pA)), false)
      assert.deepEqual(await S.setGalleryEnabled(sdb, { orgId: orgA, projectId: pA, profileId: prof, enabled: true }), { ok: true })
      assert.equal((await S.getGallerySettings(sdb, orgA, pA)).enabled, true)
      assert.equal(S.galleryVisible(await S.getGallerySettings(sdb, orgA, pA)), true)
      // B's project is untouched, and reading it as workspace A finds nothing.
      assert.equal((await S.getGallerySettings(sdb, orgB, pB)).enabled, false)
      assert.equal((await S.getGallerySettings(sdb, orgA, pB)).enabled, false)
    })

    await test('a row cannot point at another workspace’s project (cross-tenant write refused by the database)', async () => {
      const r = await S.setGalleryEnabled(sdb, { orgId: orgA, projectId: pB, profileId: prof, enabled: true })
      assert.equal(r.ok, false)
      assert.equal((await one(`SELECT count(*)::int n FROM public.project_gallery WHERE project_id = $1`, [pB])).n, 0)
      await assert.rejects(() => c.query(`INSERT INTO public.project_gallery (project_id, org_id) VALUES ($1, $2)`, [pB, orgA]), /not in this workspace/)
      await assert.rejects(() => c.query(`UPDATE public.project_gallery SET org_id = $1 WHERE project_id = $2`, [orgB, pA]), /not in this workspace|cannot move/)
    })

    await test('the aerial columns move together and storage paths must be shaped <org>/<project>/<file>', async () => {
      const n = names(orgA, pA, 'abc123')
      await assert.rejects(() => c.query(`UPDATE public.project_gallery SET aerial_path = $1 WHERE project_id = $2`, [n.desktop, pA]), /project_gallery_aerial_together/)
      await assert.rejects(() => c.query(`UPDATE public.project_gallery SET aerial_path=$1, aerial_mobile_path=$2, aerial_width=5000, aerial_height=100 WHERE project_id=$3`, [n.desktop, n.mobile, pA]), /check/i)
      await assert.rejects(() => c.query(`UPDATE public.project_gallery SET aerial_path='../../etc/x', aerial_mobile_path=$1, aerial_width=100, aerial_height=100 WHERE project_id=$2`, [n.mobile, pA]), /check/i)
      await c.query(`UPDATE public.project_gallery SET aerial_path=$1, aerial_mobile_path=$2, aerial_width=4096, aerial_height=2304 WHERE project_id=$3`, [n.desktop, n.mobile, pA])
      const g = await S.getGallerySettings(sdb, orgA, pA)
      assert.deepEqual(g.aerial, { path: n.desktop, mobilePath: n.mobile, width: 4096, height: 2304 })
    })

    await test('signing refuses a path outside the project’s folder, and works for its own (private bucket, short-lived link)', async () => {
      const own = names(orgA, pA, 'abc123')
      const store = sdb.storage.from(G.GALLERY_BUCKET)
      assert.equal((await store.upload(own.desktop, Buffer.from('RIFF'), { contentType: 'image/webp', upsert: true })).error, null)
      assert.equal((await store.upload(own.mobile, Buffer.from('RIFF'), { contentType: 'image/webp', upsert: true })).error, null)
      const urls = await S.aerialUrls(sdb, orgA, pA, await S.getGallerySettings(sdb, orgA, pA))
      assert.ok(urls && /token=/.test(urls.desktop) && /token=/.test(urls.mobile))
      // Settings that point into another workspace's folder are never signed.
      const foreign = { enabled: true, aerial: { path: names(orgB, pB, 'x').desktop, mobilePath: names(orgB, pB, 'x').mobile, width: 100, height: 100 } }
      assert.equal(await S.aerialUrls(sdb, orgA, pA, foreign), null)
      // Anonymous access to the object (no token) is refused: the bucket is not public.
      const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${G.GALLERY_BUCKET}/${own.desktop}`)
      assert.notEqual(res.status, 200)
    })

    await test('removing the aerial clears the row and deletes its files; a second remove is a no-op', async () => {
      const own = names(orgA, pA, 'abc123')
      assert.deepEqual(await S.removeAerial(sdb, { orgId: orgA, projectId: pA, profileId: prof }), { ok: true })
      assert.equal((await S.getGallerySettings(sdb, orgA, pA)).aerial, null)
      const { data } = await sdb.storage.from(G.GALLERY_BUCKET).list(`${orgA}/${pA}`)
      assert.equal((data ?? []).some((f) => own.desktop.endsWith(f.name) || own.mobile.endsWith(f.name)), false)
      assert.deepEqual(await S.removeAerial(sdb, { orgId: orgA, projectId: pA, profileId: prof }), { ok: true })
    })

    await test('a finish call with a path outside the caller’s hand-over folder is refused', async () => {
      const r = await S.finishAerialUpload(sdb, { orgId: orgA, projectId: pA, profileId: prof, path: `tmp/${orgB}/${crypto.randomUUID()}`, page: { width: 100, height: 100 } })
      assert.equal(r.ok, false); assert.equal(r.status, 400)
      const r2 = await S.finishAerialUpload(sdb, { orgId: orgA, projectId: pA, profileId: prof, path: `tmp/${orgA}/${crypto.randomUUID()}`, page: null })
      assert.equal(r2.ok, false); assert.equal(r2.status, 409)
    })

    await test('deleting a project removes its gallery row', async () => {
      await c.query(`DELETE FROM public.projects WHERE id = $1`, [pA])
      assert.equal((await one(`SELECT count(*)::int n FROM public.project_gallery WHERE org_id = $1`, [orgA])).n, 0)
    })
  } finally {
    await sdb.storage.from(G.GALLERY_BUCKET).remove([`${orgA}/${pA}/aerial-abc123.webp`, `${orgA}/${pA}/aerial-abc123-m.webp`]).catch(() => {})
    await c.query('DELETE FROM public.organisations WHERE id = ANY($1)', [[orgA, orgB]]).catch(() => {})
    await c.query('DELETE FROM auth.users WHERE id = $1', [authId]).catch(() => {})
    await c.end()
  }
  console.log(`\nP85 virtual gallery: ${passed} checks passed.`)
}
main().catch((e) => { console.error(e); process.exit(1) })
