// Site walk-in QR check-in: token rules, visitor checks, and the guarantees the routes and page must keep.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const W = jiti(path.join(root, 'lib/walk-in/walk-in.ts'))
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

test('a token is 256 random bits, URL-safe, unique, and only its hash is stored', () => {
  const a = W.newWalkInToken(), b = W.newWalkInToken()
  assert.notEqual(a, b)
  assert.equal(W.cleanWalkInToken(a), a)
  assert.match(W.hashWalkInToken(a), /^[0-9a-f]{64}$/)
  assert.notEqual(W.hashWalkInToken(a), W.hashWalkInToken(b))
  assert.equal(W.hashWalkInToken(a), W.hashWalkInToken(a))
  for (const bad of ['', 'short', a + 'x', a.slice(1) + '!', '../etc/passwd', null, undefined, 42]) assert.equal(W.cleanWalkInToken(bad), null)
})

test('the visitor check accepts a name and an Indian mobile, trims, and says what is wrong otherwise', () => {
  const ok = W.checkWalkIn({ name: '  Asha   Rao ', mobile: '+91 98765-43210', interest: ' 3BHK ' })
  assert.deepEqual(ok, { ok: true, value: { name: 'Asha Rao', phone: '9876543210', interest: '3BHK' } })
  assert.equal(W.checkWalkIn({ name: 'A', mobile: '9876543210' }).field, 'name')
  assert.equal(W.checkWalkIn({ name: 'Asha', mobile: '12345' }).field, 'mobile')
  assert.equal(W.checkWalkIn({ name: 'Asha', mobile: '9876543210' }).value.interest, null)
})

test('the thank-you names only the rep’s first name and carries no lead data', () => {
  assert.equal(W.firstNameOf('Ravi Kumar'), 'Ravi')
  assert.equal(W.firstNameOf(''), null)
  assert.match(W.thanksMessage('Ravi'), /Ravi will be with you/)
  assert.match(W.thanksMessage(null), /member of our team/)
})

test('the public route is strict, rate-limited, honeypot-guarded and never returns lead data', () => {
  const r = read('app/api/public/walk-in/[token]/route.ts')
  assert.match(r, /\.strict\(\)/); assert.match(r, /checkDistributedRateLimit/); assert.match(r, /parsed\.data\.website/)
  assert.match(r, /cleanWalkInToken/); assert.match(r, /resolveWalkInToken/)
  assert.ok(!/leadId|lead_id|orgId/.test(r.split('export async function POST')[1].split('recordWalkIn')[1]), 'the answer must not carry ids')
})

test('the staff route is manager-only to change, audited, and shows the link once', () => {
  const r = read('app/api/projects/[projectId]/walk-in/route.ts')
  assert.match(r, /authorizeProjectAccess/); assert.match(r, /canManageRouting/)
  assert.match(r, /walk_in\.link_created/); assert.match(r, /walk_in\.link_revoked/)
  const s = read('lib/walk-in/server.ts')
  assert.ok(!/select\([^)]*token[^_]/.test(s.replace(/token_hash/g, '')), 'a token is never read back')
})

test('the page is not indexed, an inactive link looks the same as an unknown one, and a repeat visitor keeps their owner', () => {
  const p = read('app/walk-in/[token]/page.tsx')
  assert.match(p, /index: false/); assert.match(p, /not active/)
  const s = read('lib/walk-in/server.ts')
  assert.match(s, /Visited again/); assert.match(s, /source: 'walk_in'/)
})

test('the migration is server-only: RLS on, no client privilege, a link cannot point at another workspace', () => {
  const m = read('supabase/migrations/20260146_walk_in_links.sql')
  assert.match(m, /ENABLE ROW LEVEL SECURITY/); assert.match(m, /REVOKE ALL ON public\.walk_in_links FROM PUBLIC, anon, authenticated/)
  assert.match(m, /not in this workspace/); assert.match(m, /token_hash\s+TEXT NOT NULL UNIQUE/)
})
