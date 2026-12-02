// tests/partner-registration.test.mjs — zero-login channel-partner registration (20260122): Indian mobile numbers,
// the configurable attribution window, receipts for every attempt, and the /cp and ?cp= aliases.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const R = await jiti.import(path.join(root, 'lib/partners/registration.ts'))
let passed = 0
const test = async (n, fn) => { await fn(); passed++; console.log(`  ✓ ${n}`) }

await test('Indian mobile numbers: every common spelling is one number; anything else is refused', () => {
  for (const v of ['9876543210', '+91 98765 43210', '+91-98765-43210', '919876543210', '09876543210', ' (+91) 98765 43210 ']) {
    assert.equal(R.normalizeIndianMobile(v), '+919876543210', v)
  }
  for (const v of ['5876543210', '987654321', '98765432100', '+1 415 555 0100', '+44 7911 123456', 'abc', '', null, 9876543210]) {
    assert.equal(R.normalizeIndianMobile(v), null, String(v))
  }
  assert.equal(R.phoneLast4('+919876543210'), '3210')
})

await test('attribution window: 7–180 days, 45 by default, junk falls back to the default', () => {
  assert.equal(R.partnerSettingsFromStored(null).attributionDays, 45)
  assert.equal(R.partnerSettingsFromStored({}).attributionDays, 45)
  assert.equal(R.partnerSettingsFromStored({ attributionDays: 60 }).attributionDays, 60)
  for (const bad of [6, 181, 30.5, '60', -1]) assert.equal(R.partnerSettingsFromStored({ attributionDays: bad }).attributionDays, 45, String(bad))
})

await test('receipts: a conflict gives the earlier date but never the other partner; credited says until when', () => {
  const fmt = (iso) => iso.slice(0, 10)
  const conflict = R.receiptMessage({ outcome: 'conflict', buyerName: 'Asha', creditedAt: '2026-11-01T10:00:00Z', lockedUntil: null }, fmt)
  assert.match(conflict, /another partner on 2026-11-01/); assert.match(conflict, /on record/)
  assert.match(R.receiptMessage({ outcome: 'credited', buyerName: 'Asha', creditedAt: null, lockedUntil: '2027-01-15T00:00:00Z' }, fmt), /until 2027-01-15/)
  assert.match(R.receiptMessage({ outcome: 'already_yours', buyerName: 'Asha', creditedAt: '2026-11-01T00:00:00Z', lockedUntil: '2026-12-16T00:00:00Z' }, fmt), /already registered Asha on 2026-11-01/)
  assert.match(R.formatIst('2026-12-02T10:35:00Z'), /2 Dec 2026/)
})

await test('public route: Indian mobile only, credit claimed atomically with a receipt, workspace only from the code', () => {
  const route = read('app/api/public/broker/[code]/route.ts')
  assert.match(route, /normalizeIndianMobile\(b\.phone\)/)
  assert.match(route, /claim_partner_attribution/); assert.match(route, /p_receipt: true/)
  assert.match(route, /const orgId = partner\.orgId/)
  assert.match(route, /p_source: 'registration_link'/)
  assert.doesNotMatch(route, /lead_partner_attributions'\)\.upsert/, 'no read-then-write claim')
  assert.match(route, /checkDistributedRateLimit/)
  // A conflict never relabels the buyer's lead or notes a credit.
  assert.match(route, /if \(row\.outcome !== 'conflict'\) \{[\s\S]*source: 'referral'/)
})

await test('aliases: /cp/CODE and /b?cp=CODE open /b/CODE, and the proxy lets them through', () => {
  assert.match(read('app/cp/[code]/page.tsx'), /redirect\(code \? `\/b\/\$\{code\}`/)
  assert.match(read('app/b/page.tsx'), /cleanPartnerCode\(Array\.isArray\(raw\) \? raw\[0\] : raw\)/)
  const proxy = read('proxy.ts')
  assert.match(proxy, /\\\/cp\\\/\[A-Za-z0-9\]\{1,20\}/)
})

await test('settings: owners and admins only, audited, bounded', () => {
  const api = read('app/api/settings/partners/route.ts')
  assert.match(api, /authorizeOrgAccess\(orgId, \['owner', 'admin'\]\)/)
  assert.match(api, /auditMember\(/); assert.match(api, /\.min\(MIN_ATTRIBUTION_DAYS\)\.max\(MAX_ATTRIBUTION_DAYS\)/)
})

await test('migration: receipts are server-only; the claim only replaces an expired credit', () => {
  const sql = read('supabase/migrations/20260122_partner_registration_receipts.sql')
  assert.match(sql, /ALTER TABLE public\.partner_registration_receipts ENABLE ROW LEVEL SECURITY/)
  assert.match(sql, /REVOKE ALL ON public\.partner_registration_receipts FROM PUBLIC, anon, authenticated/)
  assert.match(sql, /WHERE a\.locked_until <= now\(\)/)
  assert.match(sql, /pg_advisory_xact_lock/); assert.match(sql, /l\.phone = v_phone AND l\.deleted_at IS NULL/)
  assert.match(sql, /a\.project_id IS NULL OR v_project IS NULL OR a\.project_id = v_project/)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.claim_partner_attribution[\s\S]*FROM PUBLIC, anon, authenticated/)
  assert.match(sql, /greatest\(7, least\(180/)
})

console.log(`partner-registration: ${passed} passed`)
