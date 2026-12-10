// tests/db-integration/p89-walk-in.test.mjs — site walk-in QR (migration 20260146) against a real database: the table is
// server-only, a link cannot point at another workspace's project, a revoked or foreign token resolves to nothing, a
// walk-in becomes a walk_in lead plus a checked-in visit in the link's own workspace, and a repeat visitor is not
// duplicated.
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
  const S = await jiti.import(path.join(root, 'lib/walk-in/server.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (sql, args) => (await c.query(sql, args)).rows[0]
  console.log('P89 — WALK-IN QR (server-only table, tenant guard, revoke, lead + visit, repeat visitor)')

  const org = async (t) => (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Walk-in ${t} ${RUN}`, `p89${t}-${RUN}`])).id
  const orgA = await org('a'), orgB = await org('b')
  const project = async (o, s) => (await one(`INSERT INTO public.projects (org_id, name, slug, category) VALUES ($1,$2,$3,'plotted_developments') RETURNING id`, [o, `Vista ${s}`, `${s}-${RUN}`])).id
  const pA = await project(orgA, 'wa'), pB = await project(orgB, 'wb')
  const phone = `9${String(Date.now()).slice(-9)}`

  try {
    await test('the table is server-only: no anon/authenticated privilege, RLS on', async () => {
      for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE'])
        assert.equal((await one(`SELECT has_table_privilege($1, 'public.walk_in_links', $2) p`, [role, priv])).p, false, `${role} ${priv}`)
      assert.equal((await one(`SELECT relrowsecurity r FROM pg_class WHERE oid = 'public.walk_in_links'::regclass`)).r, true)
    })

    let tokenA
    await test('a link is made for a project in its own workspace; only the hash is stored', async () => {
      const made = await S.createWalkInLink(sdb, { orgId: orgA, projectId: pA, profileId: null, label: 'Main lounge' })
      assert.equal(made.ok, true); tokenA = made.token
      const row = await one(`SELECT token_hash FROM public.walk_in_links WHERE id = $1`, [made.id])
      assert.notEqual(row.token_hash, tokenA); assert.match(row.token_hash, /^[0-9a-f]{64}$/)
      assert.equal((await S.listWalkInLinks(sdb, orgA, pA)).length, 1)
      assert.equal((await S.listWalkInLinks(sdb, orgB, pA)).length, 0)
    })

    await test('a link cannot point at another workspace’s project (refused by the database)', async () => {
      const r = await S.createWalkInLink(sdb, { orgId: orgA, projectId: pB, profileId: null })
      assert.equal(r.ok, false)
      await assert.rejects(() => c.query(`INSERT INTO public.walk_in_links (org_id, project_id, token_hash) VALUES ($1,$2,$3)`, [orgA, pB, crypto.randomBytes(32).toString('hex')]), /not in this workspace/)
    })

    await test('the token resolves to its own workspace and project, and nothing else does', async () => {
      const r = await S.resolveWalkInToken(sdb, tokenA)
      assert.equal(r.orgId, orgA); assert.equal(r.projectId, pA)
      assert.equal(await S.resolveWalkInToken(sdb, crypto.randomBytes(32).toString('base64url')), null)
    })

    await test('a walk-in becomes a walk_in lead and a checked-in visit in the link’s workspace only', async () => {
      const link = await S.resolveWalkInToken(sdb, tokenA)
      const out = await S.recordWalkIn(sdb, link, { name: 'Asha Rao', phone, interest: '3BHK' })
      assert.equal(out.ok, true); assert.equal(out.repeat, false)
      const lead = await one(`SELECT id, source, project_id, org_id FROM public.leads WHERE org_id = $1 AND phone LIKE $2`, [orgA, `%${phone}`])
      assert.equal(lead.source, 'walk_in'); assert.equal(lead.project_id, pA)
      const v = await one(`SELECT status, project_id FROM public.site_visits WHERE lead_id = $1`, [lead.id])
      assert.equal(v.status, 'checked_in'); assert.equal(v.project_id, pA)
      assert.equal((await one(`SELECT count(*)::int n FROM public.leads WHERE org_id = $1`, [orgB])).n, 0)
      assert.equal((await S.todaysWalkIns(sdb, orgA, pA)).length, 1)
      assert.equal((await S.todaysWalkIns(sdb, orgB, pA)).length, 0)
    })

    await test('a repeat visitor is not duplicated; a second visit is recorded', async () => {
      const link = await S.resolveWalkInToken(sdb, tokenA)
      const out = await S.recordWalkIn(sdb, link, { name: 'Asha Rao', phone, interest: null })
      assert.equal(out.ok, true); assert.equal(out.repeat, true)
      assert.equal((await one(`SELECT count(*)::int n FROM public.leads WHERE org_id = $1 AND phone LIKE $2`, [orgA, `%${phone}`])).n, 1)
      assert.equal((await one(`SELECT count(*)::int n FROM public.site_visits WHERE org_id = $1`, [orgA])).n, 2)
    })

    await test('a turned-off link resolves to nothing and cannot be turned off from another workspace', async () => {
      const id = (await S.listWalkInLinks(sdb, orgA, pA))[0].id
      assert.equal(await S.revokeWalkInLink(sdb, { orgId: orgB, linkId: id }), false)
      assert.notEqual(await S.resolveWalkInToken(sdb, tokenA), null)
      assert.equal(await S.revokeWalkInLink(sdb, { orgId: orgA, linkId: id }), true)
      assert.equal(await S.resolveWalkInToken(sdb, tokenA), null)
      await assert.rejects(() => c.query(`UPDATE public.walk_in_links SET token_hash = $1 WHERE id = $2`, [crypto.randomBytes(32).toString('hex'), id]), /cannot move or change/)
    })
  } finally {
    await c.query(`DELETE FROM public.organisations WHERE id = ANY($1)`, [[orgA, orgB]]).catch(() => {})
    await c.end()
  }
  console.log(`\nP89 passed (${passed}).`)
}
main().catch((e) => { console.error(e); process.exit(1) })
