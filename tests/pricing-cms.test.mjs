// tests/pricing-cms.test.mjs — Console → Pricing (20260125): every pricing model becomes the right catalogue fields;
// quotes for any team size; annual set three ways; discounts validated; only the Platform Owner and platform admins
// edit; the website shows amounts only when published and never for "Talk to us" plans.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const M = await jiti.import(path.join(root, 'lib/pricing/model.ts'))
const { CAN } = await jiti.import(path.join(root, 'lib/platform/portal.ts'))
let passed = 0
const test = async (n, fn) => { await fn(); passed++; console.log(`  ✓ ${n}`) }
const base = { monthlyRupees: 0, perUserRupees: 0, users: 5, annualMode: 'months_free', annualValue: 2, monthlyOffered: true, setupFeeRupees: 0 }
const price = (i) => { const r = M.toStoredPrice({ ...base, ...i }); assert.ok(r.ok, r.error); return r.price }

await test('package: ₹12,000 incl. 10 users, ₹900 per extra; 2 months free → annual 10 months', () => {
  const p = price({ model: 'package', monthlyRupees: 12000, perUserRupees: 900, users: 10 })
  assert.deepEqual([p.monthly_cents, p.annual_cents, p.seat_cents, p.included_seats, p.annual_seat_months], [1200000, 12000000, 90000, 10, 10])
  assert.equal(M.quote(p, 8, 'monthly'), 1200000)
  assert.equal(M.quote(p, 15, 'monthly'), 1200000 + 5 * 90000)
  assert.equal(M.quote(p, 15, 'annual'), 12000000 + 5 * 90000 * 10)
})

await test('per user with a minimum of 5: below the minimum pays for 5', () => {
  const p = price({ model: 'per_user', perUserRupees: 600, users: 5, annualMode: 'percent_off', annualValue: 20 })
  assert.equal(p.min_users, 5); assert.equal(p.monthly_cents, 5 * 60000); assert.equal(p.seat_cents, 60000)
  assert.equal(M.quote(p, 2, 'monthly'), 300000); assert.equal(M.quote(p, 7, 'monthly'), 420000)
  assert.equal(p.annual_seat_months, 9.6); assert.equal(p.annual_cents, Math.round(300000 * 9.6))
  assert.match(M.describePrice(p), /per user \/ month · minimum 5 users/)
})

await test('fixed package: no extra users; quote is null above the cap', () => {
  const p = price({ model: 'fixed', monthlyRupees: 9999, users: 15, annualMode: 'explicit', annualValue: 99990 })
  assert.equal(p.seat_cents, 0); assert.equal(M.quote(p, 15, 'annual'), 9999000); assert.equal(M.quote(p, 16, 'monthly'), null)
})

await test('annual-only, monthly-only, and "talk to us"', () => {
  const annualOnly = price({ model: 'package', monthlyRupees: 1000, perUserRupees: 100, monthlyOffered: false })
  assert.equal(annualOnly.monthly_cents, 0); assert.ok(annualOnly.annual_cents > 0); assert.equal(M.quote(annualOnly, 5, 'monthly'), null)
  const monthlyOnly = price({ model: 'package', monthlyRupees: 1000, perUserRupees: 100, annualMode: 'none' })
  assert.equal(monthlyOnly.annual_cents, 0)
  const q = price({ model: 'quote' })
  assert.equal(q.monthly_cents + q.annual_cents, 0); assert.equal(M.quote(q, 5, 'monthly'), null); assert.equal(M.describePrice(q), 'Talk to us')
})

await test('bad input is explained, not saved', () => {
  for (const [i, msg] of [
    [{ model: 'package', monthlyRupees: 1000, perUserRupees: 0 }, /extra-user price/],
    [{ model: 'per_user', perUserRupees: 0 }, /price per user/],
    [{ model: 'package', monthlyRupees: 1000, perUserRupees: 10, users: 0 }, /1–10,000/],
    [{ model: 'package', monthlyRupees: 1000, perUserRupees: 10, annualMode: 'percent_off', annualValue: 95 }, /0–90%/],
    [{ model: 'package', monthlyRupees: 1000, perUserRupees: 10, annualMode: 'explicit', annualValue: 13000 }, /at most 12/],
    [{ model: 'package', monthlyRupees: 1000, perUserRupees: 10, annualMode: 'none', monthlyOffered: false }, /at least monthly or annual/],
  ]) { const r = M.toStoredPrice({ ...base, ...i }); assert.equal(r.ok, false); assert.match(r.error, msg) }
})

await test('editing starts from the stored price (round trip)', () => {
  for (const i of [{ model: 'package', monthlyRupees: 12000, perUserRupees: 900, users: 10 }, { model: 'per_user', perUserRupees: 600, users: 5, annualMode: 'percent_off', annualValue: 20 }]) {
    const p = price(i); const again = price(M.toInput(p)); assert.deepEqual(again, p)
  }
})

await test('setup fee: one-time, optionally waived on annual billing (only when there is a fee and an annual price)', () => {
  const p = price({ model: 'package', monthlyRupees: 14400, perUserRupees: 800, users: 10, annualMode: 'explicit', annualValue: 144000, setupFeeRupees: 15000, setupWaivedAnnual: true })
  assert.deepEqual([p.setup_fee_cents, p.setup_fee_waived_annual, p.annual_seat_months], [1500000, true, 10])
  assert.equal(price({ model: 'package', monthlyRupees: 14400, perUserRupees: 800, users: 10, annualMode: 'none', setupFeeRupees: 15000, setupWaivedAnnual: true }).setup_fee_waived_annual, false, 'no annual price → nothing to waive on')
  assert.equal(price({ model: 'package', monthlyRupees: 14400, perUserRupees: 800, users: 10, setupWaivedAnnual: true }).setup_fee_waived_annual, false, 'no fee → nothing to waive')
  assert.equal(M.toInput(p).setupWaivedAnnual, true)
  // Founder catalogue (Dec 2026): Starter ₹14,400/mo or ₹1,44,000/yr, 10 users, +₹800/user; 11 users annual = ₹1,52,000.
  assert.equal(M.quote(p, 11, 'annual'), 14400000 + 80000 * 10)
  assert.match(read('components/marketing/PricingPlans.tsx'), /no setup fee on annual billing/)
  assert.match(read('supabase/migrations/20260126_pricing_setup_waiver.sql'), /coalesce\(\(v->>'setup_fee_waived_annual'\)::boolean, false\)/)
})

await test('demo form lists the plans shown on /pricing (catalogue), with the built-in list as fallback', () => {
  const demo = read('app/demo/page.tsx')
  assert.match(demo, /const view = await pricingView\(\)/); assert.match(demo, /plans=\{plans\}/)
  assert.match(read('components/marketing/DemoRequestForm.tsx'), /plans = BUILT_IN/)
})

await test('discounts: codes, percent/amount, periods, dates; never below ₹1', () => {
  assert.equal(M.cleanDiscountCode(' launch20 '), 'LAUNCH20'); assert.equal(M.cleanDiscountCode(''), null); assert.equal(M.cleanDiscountCode('a b'), 'INVALID')
  const ok = { code: 'LAUNCH20', name: 'Launch', publicLabel: null, kind: 'percent', value: 20, planCodes: null, cycles: ['annual'], duration: 'once', periods: null, startsAt: null, endsAt: null, maxRedemptions: null, showOnWebsite: false }
  assert.equal(M.validateDiscount(ok), null)
  assert.match(M.validateDiscount({ ...ok, value: 120 }), /between 0 and 100/)
  assert.match(M.validateDiscount({ ...ok, duration: 'repeating', periods: null }), /1–60/)
  assert.match(M.validateDiscount({ ...ok, cycles: [] }), /monthly, annual or both/)
  assert.match(M.validateDiscount({ ...ok, startsAt: '2027-01-02T00:00:00Z', endsAt: '2027-01-01T00:00:00Z' }), /after the start/)
  assert.equal(M.discountOff({ kind: 'percent', value: 20 }, 100000), 20000)
  assert.equal(M.discountOff({ kind: 'amount', value: 5000 }, 100000), 99900)
})

await test('access: Platform Owner and platform admins edit; finance and sales managers read; others nothing', () => {
  assert.deepEqual([...CAN.pricing], ['super_admin', 'platform_admin'])
  assert.ok(CAN.pricingView.includes('finance_admin')); assert.ok(!CAN.pricingView.includes('support_agent')); assert.ok(!CAN.pricingView.includes('sales_rep'))
  const route = read('app/api/platform/pricing/route.ts')
  assert.match(route, /staffActor\('pricing'\)/)
  const dal = read('lib/dal/pricing-catalogue.ts')
  assert.equal((dal.match(/if \(!can\(actor\.role, 'pricing'\)\)/g) ?? []).length, 6, 'every write re-checks the role')
  assert.match(dal, /audit\(db, actor, 'pricing\.prices_saved'/)
  // Catalogue plans can't collide with provisioning-by-tier: reserved codes refused, tier = the plan's own code.
  assert.match(dal, /tier: i\.code/); assert.match(dal, /RESERVED_PLAN_CODE = \/\^\(free\|starter\|growth\|enterprise\|custom\)\(_\(developer\|channel_partner\)\)\?\$\//)
})

await test('website: amounts only when published, never for "talk to us"; falls back to built-in plans', () => {
  const v = read('lib/marketing/pricing-view.ts')
  assert.match(v, /price: c\.settings\.pricesPublished && p\.current && p\.current\.pricing_model !== 'quote' \? p\.current : null/)
  assert.match(v, /if \(!c \|\| c\.plans\.length === 0\) return builtInView\(\)/)
  assert.match(read('app/pricing/page.tsx'), /<PricingPlans view=\{view\} \/>/)
})

await test('billing: discount code reaches the invoice function; annual extra users use the plan’s months', () => {
  assert.match(read('lib/dal/billing.ts'), /p_discount_code: a\.discountCode\?\.trim\(\) \|\| null/)
  const sql = read('supabase/migrations/20260125_pricing_cms.sql')
  assert.match(sql, /pricing_discount_for\(p_org, p_plan_code, p_cycle, v_list, p_discount_code\)/)
  assert.match(sql, /contracted_annual_seat_months ELSE 1 END/)
  assert.doesNotMatch(sql.slice(sql.indexOf('FUNCTION public.billing_issue_renewal_invoice')), /THEN 10 ELSE 1/)
})

console.log(`pricing-cms: ${passed} passed`)
