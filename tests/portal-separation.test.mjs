// tests/portal-separation.test.mjs — staff sign in only on /staff, clients only on /login, enforced on the server;
// staff invitations are e-mailed. Module test on the real code via jiti plus structural checks of the guards.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const P = await jiti.import(path.join(root, 'lib/auth/portal.ts'))
let passed = 0
const test = async (name, fn) => { await fn(); passed++; console.log(`  ✓ ${name}`) }

const fakeDb = (staffRow) => ({ from: () => { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: staffRow }) }; return q } })

await test('portalOf: an active staff record → staff; anyone else → client', async () => {
  assert.equal(await P.portalOf(fakeDb({ id: 'pu1' }), 'u1'), 'staff')
  assert.equal(await P.portalOf(fakeDb(null), 'u1'), 'client')
})

await test('portalProblem: the right page passes; the wrong page names the right one', () => {
  assert.equal(P.portalProblem('staff', 'staff'), null)
  assert.equal(P.portalProblem('client', 'client'), null)
  const a = P.portalProblem('staff', 'client')
  assert.equal(a.home, '/login'); assert.match(a.message, /client account/)
  const b = P.portalProblem('client', 'staff')
  assert.equal(b.home, '/staff'); assert.match(b.message, /RE team account/)
})

await test('sign-in check ends a wrong-portal session on the server', () => {
  const r = read('app/api/auth/portal/route.ts')
  assert.match(r, /auth\.getUser\(\)/)
  assert.match(r, /signOut\(\{ scope: 'local' \}\)/)
  assert.match(r, /status: 403/)
  for (const f of ['components/staff/StaffSignIn.tsx', 'components/login/CustomerSignIn.tsx', 'components/auth/LoginForm.tsx']) {
    assert.match(read(f), /checkPortal\(/, `${f} runs the portal check after signing in`)
  }
})

await test('backend guards: workspaces and their APIs refuse staff; the console refuses non-staff', () => {
  assert.match(read('lib/auth/tenant.ts'), /portalOf\(service, auth\.user\.id\)[\s\S]*WRONG_PORTAL/)
  assert.match(read('lib/dal/workspace.ts'), /portal === 'staff'\) redirect\('\/platform'\)/)
  assert.match(read('app/(dashboard)/select-org/page.tsx'), /portalOf\(createServiceClient\(\), user\.id\)\) === 'staff'\) redirect\('\/platform'\)/)
  assert.match(read('lib/auth/platform.ts'), /\.from\('platform_users'\)[\s\S]*\.eq\('is_active', true\)/)
})

await test('staff invitations: e-mailed via the outbox with the link encrypted; resend for never-signed-in staff', () => {
  const portal = read('lib/platform/portal.ts')
  assert.match(portal, /template: 'staff\.invite'/)
  assert.match(portal, /linkEnc: sealForPayload\(i\.link\)/)
  assert.match(portal, /export async function resendStaffInvite/)
  assert.match(portal, /if \(setupFinished\(u\?\.user\)\) return fail/)
  const t = read('lib/email/templates.ts')
  assert.match(t, /async 'staff\.invite'\(p, \{ db \}\)/)
  assert.match(t, /decryptCredential\(str\(p\.linkEnc\)\)/)
  assert.match(t, /return \{ skip: 'They have already finished setting up\.' \}/)
  assert.match(read('app/auth/confirm/route.ts'), /searchParams\.get\('for'\) === 'staff'/)
  assert.match(read('app/api/platform/staff/[id]/invite/route.ts'), /staffActor\('staff'\)/)
})

console.log(`portal-separation: ${passed} passed`)
