// tests/db-integration/p68-rls-audit.test.mjs — the RLS audit (docs/security/RLS_AUDIT.md) as a standing check on
// a clean reset of every migration: every table in public has row-level security on; no policy lets anonymous
// callers in unconditionally (except published microsites); no INSERT policy is WITH CHECK (true); anonymous
// callers can't create profiles (20260124); workspace backups sit in a private bucket (20260123).
import assert from 'node:assert/strict'
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }
const PUBLIC_READ_ALLOWED = new Set(['project_microsites.public_microsite_read'])

async function main() {
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const q = async (s, p) => (await c.query(s, p)).rows
  console.log('P68 — RLS AUDIT')
  try {
    await test('every table in public has row-level security on', async () => {
      const off = await q(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                            WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity ORDER BY 1`)
      assert.deepEqual(off.map((r) => r.relname), [])
    })
    await test('no policy lets anonymous callers in unconditionally (except published microsites)', async () => {
      const rows = await q(`SELECT tablename || '.' || policyname AS id FROM pg_policies
                             WHERE schemaname = 'public' AND roles && ARRAY['anon', 'public']::name[]
                               AND btrim(coalesce(qual, with_check, '')) IN ('true', '(true)')`)
      assert.deepEqual(rows.map((r) => r.id).filter((id) => !PUBLIC_READ_ALLOWED.has(id)), [])
    })
    await test('no policy for any role reads or changes rows unconditionally (cross-workspace leak)', async () => {
      const rows = await q(`SELECT tablename || '.' || policyname AS id FROM pg_policies
                             WHERE schemaname = 'public' AND btrim(coalesce(qual, '')) IN ('true', '(true)')`)
      assert.deepEqual(rows.map((r) => r.id), [])
    })
    await test('no INSERT or ALL policy is WITH CHECK (true) for any role', async () => {
      const rows = await q(`SELECT tablename || '.' || policyname AS id FROM pg_policies
                             WHERE schemaname = 'public' AND cmd IN ('INSERT', 'ALL') AND btrim(coalesce(with_check, '')) IN ('true', '(true)')`)
      assert.deepEqual(rows.map((r) => r.id), [])
    })
    await test('anonymous callers cannot create profiles', async () => {
      await c.query('BEGIN'); await c.query('SET LOCAL ROLE anon')
      await assert.rejects(c.query(`INSERT INTO public.profiles (full_name, auth_user_id) VALUES ('p68', gen_random_uuid())`), /permission denied|row-level security/)
      await c.query('ROLLBACK')
    })
    await test('workspace backups are in a private bucket nobody but the server can read', async () => {
      const [b] = await q(`SELECT public FROM storage.buckets WHERE id = 'workspace-exports'`)
      assert.equal(b?.public, false)
      const pol = await q(`SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND coalesce(qual, '') || coalesce(with_check, '') LIKE '%workspace-exports%'`)
      assert.deepEqual(pol, [])
    })
  } finally { await c.end() }
  console.log(`P68: ${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
