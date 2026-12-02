// tests/demo-access.test.mjs — the showcase demo login managed in the console (lib/demo/showcase.ts, 20260114).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
let passed = 0
const test = (name, fn) => { fn(); passed++; console.log(`  ✓ ${name}`) }

const sql = read('supabase/migrations/20260114_demo_access.sql')
const lib = read('lib/demo/showcase.ts')

test('demo_access is server-only (RLS on, no anon/authenticated grants)', () => {
  assert.match(sql, /ALTER TABLE public\.demo_access ENABLE ROW LEVEL SECURITY/)
  assert.match(sql, /REVOKE ALL ON public\.demo_access FROM PUBLIC, anon, authenticated/)
  for (const fn of ['demo_showcase_create_org(TEXT, TEXT)', 'demo_showcase_purge_org(UUID)']) {
    assert.ok(sql.includes(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated`), fn)
  }
})

test('is_demo stays immutable; only the showcase function may create one demo workspace in production', () => {
  assert.match(sql, /NEW\.is_demo IS DISTINCT FROM OLD\.is_demo THEN\s+RAISE EXCEPTION/)
  assert.match(sql, /current_setting\('regrow\.demo_showcase', true\)/)
  assert.match(sql, /The demo workspace already exists/)
})

test('reset deletes only the recorded showcase workspace that is is_demo', () => {
  assert.match(sql, /WHERE d\.org_id = p_org AND o\.is_demo/)
  assert.match(sql, /DELETE FROM public\.organisations WHERE id = p_org AND is_demo/)
  assert.match(sql, /WHERE singleton;/, 'UPDATE has a WHERE clause (pg_safeupdate)')
})

test('the demo login: Sales manager (no settings/team/billing), never an existing account, off = banned + signed out', () => {
  assert.match(lib, /DEMO_ROLE = 'manager'/)
  assert.match(lib, /That e-mail already belongs to an RE account/)
  assert.match(lib, /ban_duration: input\.enabled \? 'none' : BANNED/)
  assert.match(lib, /revoke_user_sessions/)
  assert.match(lib, /mfa\.deleteFactor/)
  assert.match(lib, /passwordProblem\(password, email\)/)
})

test('no e-mail is ever sent from a demo workspace', () => {
  assert.match(read('lib/email/service.ts'), /if \(o\?\.is_demo\) return fail\('skipped'/)
})

test('console: Platform Owner / admin only, MFA-verified route', () => {
  assert.match(read('lib/platform/portal.ts'), /demo: \['super_admin', 'platform_admin'\]/)
  const route = read('app/api/platform/demo/route.ts')
  assert.equal((route.match(/staffActor\('demo'\)/g) ?? []).length, 3)
})

console.log(`demo-access: ${passed} passed`)
