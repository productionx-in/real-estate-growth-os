// tests/marketing-pricing.test.mjs — price list and ROI maths behind /pricing (real lib/marketing/pricing.ts via jiti).
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const m = await jiti.import(path.join(root, 'lib/marketing/pricing.ts'))

let passed = 0
const test = (name, fn) => { fn(); passed++; console.log(`  ✓ ${name}`) }
const leads = m.ROI_REFERENCE_PLAN
const agencies = m.AGENCY_PLAN
const growth = m.PUBLIC_PLANS.find((p) => p.id === 'growth')

console.log('MARKETING PRICING')
test('developer tiers (brief P2.9): pilot, Growth 2 projects / 15 seats, Pro 4 projects / 25 seats, Archive Hold; no amounts', () => {
  assert.deepEqual(m.PUBLIC_PLANS.map((p) => p.id), ['pilot', 'growth', 'pro', 'archive'])
  assert.equal(growth.limits, '2 projects · 15 seats'); assert.equal(m.PUBLIC_PLANS.find((p) => p.id === 'pro').limits, '4 projects · 25 seats')
  for (const p of m.REQUEST_PLANS) assert.equal(p.monthlyInr, null, `${p.id} has no public amount until the founder approves one`)
  assert.ok(m.REQUEST_PLANS.some((p) => p.id === 'agencies'), 'agencies can still ask')
})
test('draft ROI reference (never shown while unpublished): ₹12,000 incl. 10 users, ₹900 extra, annual = 10 months', () => {
  assert.deepEqual([leads.monthlyInr, leads.includedUsers, leads.extraUserInr, leads.annualInr], [12000, 10, 900, 120000])
})
test('monthly price adds extra users only above the included seats', () => {
  assert.equal(m.monthlyPriceFor(leads, 1), 12000)
  assert.equal(m.monthlyPriceFor(leads, 10), 12000)
  assert.equal(m.monthlyPriceFor(leads, 15), 12000 + 5 * 900)
  assert.equal(m.monthlyPriceFor(agencies, 7), null)
  assert.equal(m.monthlyPriceFor(growth, 200), null)
})
test('every plan maps to a plan code the public onboarding endpoint accepts', () => {
  for (const p of m.REQUEST_PLANS) assert.ok(['free', 'starter', 'growth', 'enterprise'].includes(p.requestPlanCode), p.id)
  assert.equal(agencies.companyType, 'channel_partner')
})
test('ROI: ₹5L spend, 1,000 leads, 30% leak, 50% recovered, 10 users', () => {
  const r = m.estimateRoi({ monthlySpendInr: 500000, monthlyLeads: 1000, leakagePct: 30, recoveryPct: 50, users: 10 })
  assert.equal(r.costPerLead, 500)
  assert.equal(r.leadsLost, 300)
  assert.equal(r.spendWasted, 150000)
  assert.equal(r.leadsRecovered, 150)
  assert.equal(r.spendRecovered, 75000)
  assert.equal(r.subscription, 12000)
  assert.equal(r.multiple, 6.25)
})
test('ROI clamps nonsense input instead of producing NaN or negatives', () => {
  const r = m.estimateRoi({ monthlySpendInr: -5, monthlyLeads: 0, leakagePct: 250, recoveryPct: NaN, users: 0 })
  for (const v of Object.values(r)) assert.ok(Number.isFinite(v) && v >= 0, JSON.stringify(r))
  assert.equal(r.subscription, 12000)
})
test('feature labels match what is live: follow-ups, escalation and routing are built, so never marked soon', () => {
  const all = m.REQUEST_PLANS.flatMap((p) => p.features)
  const soon = all.filter((f) => f.soon).map((f) => f.text)
  assert.ok(all.some((f) => /reminder/i.test(f.text)), 'follow-up reminders are listed')
  assert.ok(!soon.some((t) => /reminder|escalat|speed-to-lead|routing/i.test(t)), 'live features are not labelled soon')
  assert.ok(!all.some((f) => /sign-on/i.test(f.text)), 'single sign-on is not built and is not listed')
})
test('prices are not published until approved (NEXT_PUBLIC_PRICES_PUBLISHED unset)', () => {
  assert.equal(m.PRICES_PUBLISHED, false)
})
test('formatInr uses Indian digit grouping', () => {
  assert.equal(m.formatInr(120000), '₹1,20,000')
})
console.log(`\nALL ${passed} MARKETING PRICING TESTS PASSED`)
