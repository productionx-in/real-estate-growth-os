// tests/pricing-studio.test.mjs — Console → Pricing redesign (front end only): the one feature checklist round-trips
// to the two stored lists; the save bar sends only what changed (website details never create a price version);
// up/down reordering renumbers only what moves; the cost preview adds or waives the setup fee; the editor still saves
// through the unchanged pricing API; and the page keeps edit vs read-only roles.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const S = await jiti.import(path.join(root, 'lib/pricing/studio.ts'))
const M = await jiti.import(path.join(root, 'lib/pricing/model.ts'))
let passed = 0
const test = async (n, fn) => { await fn(); passed++; console.log(`  ✓ ${n}`) }

await test('features: stored lists → one checklist (website order first, in-app-only after, no duplicates)', () => {
  const list = S.mergeFeatures(['Lead inbox', 'Calling desk', 'API access'], [{ text: 'Lead inbox' }, { text: 'Plot maps' }, { text: 'AI scoring', soon: true }, { text: 'lead inbox' }])
  assert.deepEqual(list, [
    { text: 'Lead inbox', tag: 'both' }, { text: 'Plot maps', tag: 'website' }, { text: 'AI scoring', tag: 'soon' },
    { text: 'Calling desk', tag: 'in_app' }, { text: 'API access', tag: 'in_app' },
  ])
})

await test('features: checklist → stored lists; "coming soon" is never an in-app entitlement; blanks dropped', () => {
  const out = S.splitFeatures([
    { text: 'Lead inbox', tag: 'both' }, { text: ' ', tag: 'both' }, { text: 'Plot maps', tag: 'website' },
    { text: 'AI scoring', tag: 'soon' }, { text: 'API access', tag: 'in_app' }, { text: 'LEAD INBOX', tag: 'in_app' },
  ])
  assert.deepEqual(out.inApp, ['Lead inbox', 'API access'])
  assert.deepEqual(out.website, [{ text: 'Lead inbox' }, { text: 'Plot maps' }, { text: 'AI scoring', soon: true }])
})

await test('features: merge then split returns what was stored (no silent edits on save)', () => {
  const inApp = ['A', 'B', 'C'], website = [{ text: 'B' }, { text: 'D' }, { text: 'E', soon: true }]
  const back = S.splitFeatures(S.mergeFeatures(inApp, website))
  assert.deepEqual(back.website, website)
  assert.deepEqual([...back.inApp].sort(), [...inApp].sort())
})

const plan = { name: 'Growth', description: null, isActive: true, publicVisible: true, displayOrder: 20, highlightLabel: 'Recommended', audience: null, limitsLabel: null, ctaLabel: 'Talk to us' }
const draft = () => ({
  display: S.displayDraft(plan),
  price: { model: 'package', monthlyRupees: 18000, perUserRupees: 750, users: 15, annualMode: 'explicit', annualValue: 180000, monthlyOffered: true, setupFeeRupees: 20000, setupWaivedAnnual: true },
  limits: { maxProjects: '2', maxUnits: '1500', maxLeads: '', trialDays: '' },
  features: [{ text: 'Lead inbox', tag: 'both' }, { text: 'Plot maps', tag: 'website' }],
})

await test('save bar: website-only edits → updatePlan only (no new price version)', () => {
  const a = draft(), b = draft()
  b.display.highlightLabel = 'Most chosen'; b.features[1].text = 'Interactive plot maps'
  assert.deepEqual(S.changedParts(a, b), { display: true, prices: false })
  assert.equal(S.saveLabel({ display: true, prices: false }, 3), 'Save website details')
})

await test('save bar: price, limit or in-app feature edits → a new version', () => {
  const a = draft()
  for (const edit of [(d) => { d.price.perUserRupees = 800 }, (d) => { d.limits.maxLeads = '5000' }, (d) => { d.features[1].tag = 'both' }]) {
    const b = draft(); edit(b)
    assert.equal(S.changedParts(a, b).prices, true)
  }
  assert.equal(S.saveLabel({ display: false, prices: true }, 3), 'Save & publish v3')
  assert.deepEqual(S.changedParts(a, draft()), { display: false, prices: false })
})

await test('save bar: retagging changes exactly the lists it touches', () => {
  const a = draft(), b = draft(); b.features[1].tag = 'both' // card unchanged, becomes an entitlement
  assert.deepEqual(S.changedParts(a, b), { display: false, prices: true })
  const c = draft(); c.features[1].tag = 'in_app'
  assert.deepEqual(S.changedParts(a, c), { display: true, prices: true })
})

await test('reorder: moving a plan renumbers 10, 20, 30… and returns only plans that change', () => {
  const plans = [{ code: 'pro', name: 'Pro', displayOrder: 30 }, { code: 'starter', name: 'Starter', displayOrder: 10 }, { code: 'growth', name: 'Growth', displayOrder: 20 }]
  assert.deepEqual(S.reorderPlans(plans, 'pro', -1), [{ code: 'pro', displayOrder: 20 }, { code: 'growth', displayOrder: 30 }])
  assert.deepEqual(S.reorderPlans(plans, 'starter', -1), [])
  assert.deepEqual(S.reorderPlans(plans, 'pro', 1), [])
  const tied = [{ code: 'b', name: 'B', displayOrder: 100 }, { code: 'a', name: 'A', displayOrder: 100 }]
  assert.deepEqual(S.reorderPlans(tied, 'b', -1), [{ code: 'b', displayOrder: 10 }, { code: 'a', displayOrder: 20 }])
})

await test('cost preview: extra users, setup fee, and the annual waiver', () => {
  const r = M.toStoredPrice(draft().price); assert.ok(r.ok)
  const annual = S.costFor(r.price, 25, 'annual')
  assert.equal(annual.setupWaived, true); assert.equal(annual.setup, 0)
  assert.equal(annual.subtotal, M.quote(r.price, 25, 'annual')); assert.equal(annual.total, annual.subtotal)
  const monthly = S.costFor(r.price, 15, 'monthly')
  assert.deepEqual(monthly, { subtotal: 1_800_000, setup: 2_000_000, total: 3_800_000, setupWaived: false })
  const quote = M.toStoredPrice({ ...draft().price, model: 'quote' }); assert.ok(quote.ok)
  assert.equal(S.costFor(quote.price, 5, 'annual'), null)
  const fixed = M.toStoredPrice({ ...draft().price, model: 'fixed', perUserRupees: 0 }); assert.ok(fixed.ok)
  assert.equal(S.costFor(fixed.price, 16, 'monthly'), null, 'a fixed package is not offered above its users')
})

await test('website card: amounts only when shown, never for "Talk to us"', () => {
  const r = M.toStoredPrice(draft().price); assert.ok(r.ok)
  const base = { code: 'growth_plan', name: 'Growth', orgType: 'developer', limitsLabel: null, audience: null, highlightLabel: null, ctaLabel: null, websiteFeatures: [] }
  assert.equal(S.planView({ ...base, current: r.price }, false).price, null)
  assert.ok(S.planView({ ...base, current: r.price }, true).price)
  const q = M.toStoredPrice({ ...draft().price, model: 'quote' })
  assert.equal(S.planView({ ...base, current: q.price }, true).price, null)
  assert.equal(S.planView({ ...base, current: r.price }, true).cta, 'Talk to us')
})

await test('editor saves through the unchanged API actions (savePrices, updatePlan, settings, saveDiscount)', () => {
  const editor = read('components/platform/pricing/PlanEditor.tsx')
  assert.match(editor, /action: 'savePrices'/); assert.match(editor, /updatePlanBody\(/)
  assert.match(editor, /changeNote: note\.trim\(\) \|\| null/)
  assert.match(read('lib/pricing/studio.ts'), /action: 'updatePlan'/)
  assert.match(read('components/platform/pricing/PricingForms.tsx'), /action: 'settings'/)
  assert.match(read('components/platform/pricing/DiscountManager.tsx'), /action: 'saveDiscount'/)
  // Turning prices on is confirmed first; nothing in the console posts anywhere else.
  assert.match(read('components/platform/pricing/PricingForms.tsx'), /Show prices on the public website now\?/)
  for (const f of fs.readdirSync(path.join(root, 'components/platform/pricing'))) {
    for (const m of read(`components/platform/pricing/${f}`).matchAll(/fetch\('([^']+)'/g)) assert.equal(m[1], '/api/platform/pricing', f)
  }
})

await test('page: three tabs; editing only for pricing editors; read-only roles still see it', () => {
  const page = read('app/platform/pricing/page.tsx')
  assert.match(page, /can\(role, 'pricingView'\)/); assert.match(page, /const canEdit = can\(role, 'pricing'\)/)
  for (const t of ['Plans', 'Discounts & codes', 'Website preview']) assert.ok(page.includes(`label: '${t}'`), t)
  const studio = read('components/platform/pricing/PlanEditor.tsx')
  assert.match(studio, /<fieldset disabled=\{!canEdit\}/); assert.match(studio, /\{canEdit && dirty && \(/)
})

await test('summary chip reads like the founder would say it', async () => {
  const { discountSummary } = S
  assert.equal(discountSummary({ code: 'HYDFOUNDER20', kind: 'percent', value: 20, duration: 'once', periods: null, cycles: ['annual'], redeemed: 0, maxRedemptions: 10 }),
    'HYDFOUNDER20 · 20% off first annual invoice · 0/10 used')
  assert.equal(discountSummary({ code: null, kind: 'amount', value: 48000, duration: 'once', periods: null, cycles: ['annual'], redeemed: 2, maxRedemptions: null }),
    'Automatic offer · ₹48,000 off first annual invoice · 2 used')
})

console.log(`pricing-studio: ${passed} passed`)
