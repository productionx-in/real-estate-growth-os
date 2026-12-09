// tests/website-claims.test.mjs — the public website must not claim what the product does not do, nor hide what it
// does (docs/marketing/WEBSITE_SEO_AUDIT_2026-11.md §I). Module test: reads the real page sources and price data.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const { REQUEST_PLANS: PUBLIC_PLANS, TRUST_BADGES } = await jiti.import(path.join(root, 'lib/marketing/pricing.ts'))
const { ROADMAP } = await jiti.import(path.join(root, 'lib/marketing/roadmap.ts'))
const { BLOCKED_PHRASES, VERIFIED_CLAIMS } = await jiti.import(path.join(root, 'lib/marketing/claims.ts'))
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
let passed = 0
function test(name, fn) { fn(); passed++; console.log(`  ✓ ${name}`) }

// The homepage's words live in lib/site-content/defaults.ts (the built-in copy, seeded as version 1 of Console →
// Website content); the page renders them. Edits made in the console pass the same claim rules (lib/site-content/schema.ts).
const homePage = read('app/page.tsx')
const home = read('lib/site-content/defaults.ts')
const { DEFAULTS } = await jiti.import(path.join(root, 'lib/site-content/defaults.ts'))
const { validateContent } = await jiti.import(path.join(root, 'lib/site-content/schema.ts'))
const features = PUBLIC_PLANS.flatMap((p) => p.features.map((f) => ({ plan: p.id, ...f })))

console.log('WEBSITE CLAIMS')

test('built features are not labelled "coming soon"', () => {
  for (const built of [/follow-up reminders/i, /speed-to-lead/i, /escalat/i]) {
    assert.deepEqual(features.filter((f) => built.test(f.text) && f.soon), [], String(built))
  }
  assert.doesNotMatch(home, /coming next/i); assert.doesNotMatch(homePage, /coming next/i)
})

test('unbuilt features are not listed at all (no SSO, no custom roles)', () => {
  assert.deepEqual(features.filter((f) => /single sign-on|custom roles/i.test(f.text)), [])
})

test('sources that need third-party setup are shown separately and say so', () => {
  const ready = DEFAULTS.home.sections.sources.items.map((i) => i.title).join(' ')
  const setup = DEFAULTS.home.sections.sourcesSetup.items.map((i) => i.title).join(' ')
  for (const needsSetup of ['Meta', 'Google', 'WhatsApp', '99acres', 'MagicBricks', 'Housing.com']) {
    assert.doesNotMatch(ready, new RegExp(needsSetup), `${needsSetup} is not "ready to use"`)
    assert.match(setup, new RegExp(needsSetup), `${needsSetup} is listed as needing setup`)
  }
  assert.match(homePage, /aria-label="Connect with your own account"/)
  assert.match(DEFAULTS.home.sections.sourcesSetup.body, /need[s]? (your business account|API access)/)
  // …and the console refuses to move one into "ready to use".
  const moved = structuredClone(DEFAULTS.home); moved.sections.sources.items.push({ title: 'Meta lead forms', body: '', href: '', label: '' })
  assert.equal(validateContent('home', moved).ok, false)
})

test('no unproven speed or setup-time promises', () => {
  assert.doesNotMatch(home, /Live in a day|live in a day/); assert.doesNotMatch(homePage, /Live in a day|live in a day/)
})

test('agencies are not promised a free workspace (each organisation has its own plan, DEC-022)', () => {
  assert.doesNotMatch(read('app/pricing/page.tsx'), /free workspace/i)
})

test('demo page does not show unfinished features', () => {
  assert.doesNotMatch(read('components/marketing/DemoRequestForm.tsx'), /being set up/i)
})

test('legal pages exist, are linked from the footer, and are published (indexable) now the owner confirmed the details', () => {
  const footer = read('components/marketing/MarketingFooter.tsx')
  assert.match(footer, /href: '\/privacy'/); assert.match(footer, /href: '\/terms'/)
  for (const f of ['app/privacy/page.tsx', 'app/terms/page.tsx']) assert.doesNotMatch(read(f), /robots:/, `${f} is not noindexed`)
  assert.match(read('lib/legal.ts'), /confirmed: true/)
  // Every service provider the code uses is named in the Privacy Policy list.
  const legal = read('lib/legal.ts')
  for (const provider of ['Supabase', 'Vercel', 'Resend', 'Razorpay']) assert.match(legal, new RegExp(`name: '${provider}'`))
})

test('hero: the approved headline; Stage 1 of the Growth OS; no unverified claims anywhere public', () => {
  assert.equal(DEFAULTS.home.sections.hero.headline, 'The Real Estate CRM Your Sales Team'); assert.equal(DEFAULTS.home.sections.hero.highlight, 'Actually Uses.')
  assert.match(homePage, /\{hero\.headline\}\{hero\.highlight && <> <span className="text-\[var\(--brand\)\]">\{hero\.highlight\}<\/span><\/>\}/)
  // Unverified commercial claims stay out of every public surface until verified (lib/marketing/claims.ts).
  assert.equal(VERIFIED_CLAIMS.liveIn48Hours, false); assert.equal(VERIFIED_CLAIMS.zeroMarkupPassThrough, false)
  const pub = ['app/page.tsx', 'app/pricing/page.tsx', 'lib/site-content/defaults.ts', 'components/marketing/MarketingShell.tsx', 'lib/marketing/pricing.ts', 'lib/marketing/roadmap.ts', 'lib/support/knowledge.ts', 'lib/support/guide.ts', 'components/marketing/PricingPlans.tsx', 'components/marketing/MarketingFooter.tsx']
  for (const f of pub) for (const re of BLOCKED_PHRASES) assert.doesNotMatch(read(f), re, `${f}: unverified claim ${re}`)
  assert.match(home, /Stage 1 of the Real Estate Growth OS/)
  // A console edit that adds an unverified claim is refused.
  const claim = structuredClone(DEFAULTS.pricing); claim.sections.included.items[3].body = 'Pass-through with 0% markup.'
  assert.equal(validateContent('pricing', claim).ok, false)
})

test('roadmap: unbuilt items say Planned — the e-mail-to-lead parser and portal push APIs are not live', () => {
  const items = ROADMAP.flatMap((s) => s.items)
  for (const unbuilt of [/e-mail-to-lead/i, /99acres/i, /MagicBricks/i, /OTP/i, /buyer portal/i]) {
    const it = items.find((i) => unbuilt.test(i.text)); assert.ok(it, String(unbuilt)); assert.equal(it.status, 'planned', it.text)
  }
  const meta = items.find((i) => /Meta and Google/.test(i.text)); assert.equal(meta.status, 'needs_setup')
  assert.equal(ROADMAP.length, 4); assert.ok(ROADMAP[0].items.every((i) => i.status !== 'planned'), 'Stage 1 is what is live')
  assert.match(homePage, /<RoadmapTrack stages={ROADMAP}/)
})

test('pricing: tiers by name, no amounts, trust commitments shown', () => {
  const plans = read('components/marketing/PricingPlans.tsx')
  assert.match(plans, /TRUST_BADGES\.map/); assert.match(plans, /Talk to us/)
  assert.deepEqual(TRUST_BADGES.map((b) => b.title), ['Permanent 1-click full data export', 'Your data, separated in the database'])
  assert.ok(fs.existsSync(path.join(root, 'app/api/settings/export/route.ts')), 'the data-export promise needs the owner export (PR 8) to be live')
})

console.log(`\nWebsite claims: ${passed} checks passed.`)
