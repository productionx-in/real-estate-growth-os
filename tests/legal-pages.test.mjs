// tests/legal-pages.test.mjs — the legal and company pages are published with owner-supplied facts only: no Draft banner,
// no placeholders for facts we have, no invented CIN/legal name/address, indexable, linked from the footer, redirects for
// the old URLs, and the refund wording promises only what the product does. Module test on the real sources (jiti).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const L = await jiti.import(path.join(root, 'lib/legal.ts'))
const U = await jiti.import(path.join(root, 'lib/site/urls.ts'))
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const PAGES = {
  '/privacy': 'app/privacy/page.tsx', '/terms': 'app/terms/page.tsx', '/refund-cancellation': 'app/refund-cancellation/page.tsx',
  '/data-deletion': 'app/data-deletion/page.tsx', '/security': 'app/security/page.tsx', '/disclaimer': 'app/disclaimer/page.tsx',
  '/about': 'app/about/page.tsx', '/contact': 'app/contact/page.tsx',
}
let passed = 0
function test(name, fn) { fn(); passed++; console.log(`  ✓ ${name}`) }

console.log('LEGAL PAGES')

test('company facts are the owner-supplied ones; unknown ones stay null, never invented', () => {
  assert.equal(L.LEGAL.confirmed, true)
  assert.equal(L.LEGAL.brand, 'Production X')
  assert.equal(L.LEGAL.phone, '+91 70753 23598')
  assert.equal(L.LEGAL.jurisdictionCity, 'Hyderabad')
  assert.equal(L.LEGAL.grievanceOfficer.name, 'Kiran Kumar Basa')
  for (const k of ['privacyEmail', 'supportEmail', 'salesEmail']) assert.equal(L.LEGAL[k], 're@productionx.in', k)
  assert.equal(L.LEGAL.cin, null, 'no CIN yet')
  assert.equal(L.LEGAL.legalName, null, 'no registered legal name yet')
  assert.equal(L.legalEntity(), 'Production X', 'the trading name is used until the registered name exists')
  assert.deepEqual(L.missingLegalFacts(), [])
})

test('page sources hard-code no email, phone, CIN, legal name or court city (they come from lib/legal.ts)', () => {
  for (const f of Object.values(PAGES)) {
    const src = read(f).replace(/^\s*\/\/.*$/gm, '')
    assert.doesNotMatch(src, /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i, `${f}: email`)
    assert.doesNotMatch(src, /\+91[\s-]?\d|\b\d{10}\b/, `${f}: phone`)
    assert.doesNotMatch(src, /\b[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}\b/, `${f}: CIN`)
    assert.doesNotMatch(src, /Private Limited|Pvt\.? Ltd/i, `${f}: legal name`)
    assert.doesNotMatch(src, /courts? (at|of) (Mumbai|Delhi|Bengaluru|Bangalore|Chennai|Hyderabad|Pune|Kolkata)/i, `${f}: jurisdiction`)
  }
})

test('no Draft banner and no placeholder on any legal page; every page is indexable with a canonical', () => {
  assert.doesNotMatch(read('components/legal/LegalPage.tsx'), /Draft —|LEGAL\.confirmed/, 'the shared layout has no draft banner')
  for (const [p, f] of Object.entries(PAGES)) {
    const src = read(f)
    assert.doesNotMatch(src, /<Pending\b/, `${f} shows no placeholder`)
    assert.doesNotMatch(src, /robots:/, `${f} is not noindexed`)
    assert.match(src, new RegExp(`canonical: '${p.replace('/', '\\/')}'`), `${f} canonical`)
  }
})

test('pages are public, light, in the footer and the sitemap; the old URLs redirect permanently', () => {
  const footer = read('components/marketing/MarketingFooter.tsx')
  const theme = read('lib/theme/runtime.ts')
  for (const p of Object.keys(PAGES)) {
    assert.ok(U.LEGAL_PATHS.includes(p), `${p} in LEGAL_PATHS (public in the proxy)`)
    if (p !== '/contact' || true) assert.match(footer, new RegExp(`href: '${p.replace('/', '\\/')}'`), `${p} in the footer`)
    assert.match(theme, new RegExp(p.replace('/', '\\/').replace('-', '\\-')), `${p} is light-only`)
  }
  assert.match(read('app/sitemap.ts'), /LEGAL\.confirmed \? LEGAL_PATHS/)
  const cfg = read('next.config.ts')
  for (const [from, to] of [['/privacy-policy', '/privacy'], ['/terms-of-service', '/terms'], ['/refund-policy', '/refund-cancellation']]) {
    assert.match(cfg, new RegExp(`source: '${from}', destination: '${to}', permanent: true`), `${from} → ${to}`)
  }
})

test('refund page promises only what the product does and invents no timing or guarantee', () => {
  const src = read('app/refund-cancellation/page.tsx')
  for (const k of Object.keys(L.REFUND_TERMS)) assert.match(src, new RegExp(`REFUND_TERMS\\.${k}`), `uses REFUND_TERMS.${k}`)
  assert.doesNotMatch(src + JSON.stringify(L.REFUND_TERMS), /\b\d+\s*(?:–|-|to)\s*\d+\s*(working )?days\b/i, 'no bank timing promises')
  assert.doesNotMatch(src + JSON.stringify(L.REFUND_TERMS), /100% refund|money-back guarantee|no questions asked/i)
  assert.match(src, /at least 24 hours before each debit/, 'mandate notice matches the product (billing_settings ≥ 24 h)')
  assert.match(src, /other than the person who requested it/, 'approval rule matches the product')
  assert.match(read('app/terms/page.tsx'), /href="\/refund-cancellation"/, 'Terms point to the refund policy')
})

test('privacy covers Meta/WhatsApp/Google data with the Limited Use statement and links to data deletion', () => {
  const src = read('app/privacy/page.tsx')
  assert.match(src, /Limited Use/)
  assert.match(src, /api-services-user-data-policy/)
  assert.match(src, /href="\/data-deletion"/)
  assert.match(src, /PENDING_SUBPROCESSORS\.filter\(\(s\) => s\.active\)/, 'a payment provider is listed only when active')
  const pending = L.PENDING_SUBPROCESSORS.find((p) => p.name.startsWith('Cashfree'))
  assert.equal(pending.active, false)
})

test('security page makes no certification, audit or uptime claim', () => {
  const src = read('app/security/page.tsx').replace(/^\s*\/\/.*$/gm, '')
  assert.doesNotMatch(src, /SOC ?2|ISO ?27001|PCI|HIPAA|GDPR[- ]compliant|penetration test|99\.\d+%|uptime/i)
})

test('data deletion tells how to disconnect Meta/Google and ask for erasure', () => {
  const src = read('app/data-deletion/page.tsx')
  assert.match(src, /Settings → Integrations/)
  assert.match(src, /privacyEmail/)
  assert.match(src, /30 days/)
})

console.log(`\nLegal pages: ${passed} checks passed.`)
