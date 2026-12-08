// tests/db-integration/p76-definer-lockdown.test.mjs — migration 20260131: no SECURITY DEFINER function in public is
// executable by anon or authenticated except the allowlist below, and service_role can run all of them. Run against a
// clean reset in CI; the same query is the production read-only check before and after the migration.
import assert from 'node:assert/strict'

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const ALLOW = {
  anon: ['auth_has_role_in_org', 'auth_is_member_of_org', 'auth_is_platform_role', 'auth_org_id', 'auth_profile_id', 'plot_map_embed_origins'],
  authenticated: ['auth_has_role_in_org', 'auth_is_member_of_org', 'auth_is_platform_role', 'auth_org_id', 'auth_profile_id', 'plot_map_embed_origins',
    'auth_new_role_sees_lead', 'auth_new_role_works_lead', 'auth_shares_team', 'reserve_employee_seat_atomic'],
}
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }

async function main() {
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  console.log('P76 — SECURITY DEFINER LOCKDOWN')
  const rows = (await c.query(`SELECT p.proname AS name, p.oid::regprocedure::text AS sig,
      has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
      has_function_privilege('service_role', p.oid, 'EXECUTE') AS service
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prosecdef AND p.prokind = 'f'`)).rows

  await test('there are SECURITY DEFINER functions to check', () => assert.ok(rows.length > 100, String(rows.length)))
  for (const role of ['anon', 'authenticated']) {
    await test(`${role} can run only the allowlisted functions`, () => {
      const extra = rows.filter((r) => r[role] && !ALLOW[role].includes(r.name)).map((r) => r.sig)
      assert.deepEqual(extra, [])
    })
  }
  await test('service_role can run every one', () => assert.deepEqual(rows.filter((r) => !r.service).map((r) => r.sig), []))
  await test('nothing is granted to PUBLIC', async () => {
    const pub = (await c.query(`SELECT p.oid::regprocedure::text AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace,
      LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      WHERE n.nspname = 'public' AND p.prosecdef AND p.prokind = 'f' AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'`)).rows
    assert.deepEqual(pub.map((r) => r.sig), [])
  })
  await test('a sensitive function is refused to anon through the same check PostgREST uses', async () => {
    await c.query('BEGIN')
    try {
      await c.query('SET LOCAL ROLE anon')
      await assert.rejects(c.query(`SELECT public.billing_hold_org('00000000-0000-0000-0000-000000000000', 'x')`), /permission denied/)
    } finally { await c.query('ROLLBACK') }
  })
  await c.end()
  console.log(`\nP76 definer lockdown: ${passed} checks passed.`)
}
main().catch((e) => { console.error(e); process.exit(1) })
