// The "RE by PX vs generic CRM" table and the persona / city pages.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const { COMPARISON_ROWS, COMPARISON_VISIBLE } = jiti(path.join(root, 'lib/marketing/comparison.ts'))
const { SOLUTION_PAGES, LOCAL_PAGES, SOLUTION_SLUGS, LOCAL_SLUGS } = jiti(path.join(root, 'lib/marketing/solution-pages.ts'))
const { CAPABILITIES } = jiti(path.join(root, 'lib/marketing/capabilities.ts'))
const { SITE_PAGES } = jiti(path.join(root, 'lib/marketing/site-pages.ts'))
const { BLOCKED_PHRASES } = jiti(path.join(root, 'lib/marketing/claims.ts'))
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

test('comparison shows at least eight rows first and the rest behind a toggle', () => {
  assert.ok(COMPARISON_VISIBLE >= 8)
  assert.ok(COMPARISON_ROWS.length > COMPARISON_VISIBLE)
  const src = read('components/marketing/ComparisonTable.tsx')
  assert.match(src, /aria-expanded/)
  assert.match(src, /hidden=/)
})

test('every RE claim in the table is a publishable capability, and setup-dependent ones say so', () => {
  for (const r of COMPARISON_ROWS) {
    if (!r.capability) continue
    const c = CAPABILITIES[r.capability]
    assert.ok(c, `${r.topic}: unknown capability ${r.capability}`)
    assert.notEqual(c.status, 'not_available', r.topic)
    if (c.status === 'needs_setup') assert.match(r.re, /connect|your own|set ?up|account/i, `${r.topic} must say it needs setup`)
  }
})

test('comparison and city pages carry no blocked claims and no named competitors', () => {
  const text = JSON.stringify([COMPARISON_ROWS, SOLUTION_PAGES, LOCAL_PAGES])
  for (const re of BLOCKED_PHRASES) assert.doesNotMatch(text, re)
  assert.doesNotMatch(text, /salesforce|hubspot|zoho|leadsquared|sell\.do|kylas/i)
})

test('every page capability exists in the register and is publishable', () => {
  for (const [slug, p] of Object.entries({ ...SOLUTION_PAGES, ...LOCAL_PAGES })) {
    assert.ok(p.metaTitle.length <= 70 && p.metaDescription.length <= 170, `${slug} meta length`)
    for (const g of p.capabilityGroups) for (const id of g.ids) {
      assert.ok(CAPABILITIES[id], `${slug}: ${id}`)
      assert.notEqual(CAPABILITIES[id].status, 'not_available', `${slug}: ${id}`)
    }
  }
})

test('city pages state their own regulator and approvals, and invent no statistics', () => {
  const need = { hyderabad: /TGRERA/, bengaluru: /K-RERA/, chennai: /TNRERA/ }
  for (const [k, re] of Object.entries(need)) assert.match(JSON.stringify(LOCAL_PAGES[k]), re, k)
  for (const [k, p] of Object.entries(LOCAL_PAGES)) assert.doesNotMatch(JSON.stringify(p), /\d+\s?%|\d+x |\d[\d,]*\+? (builders|developers|customers)/i, k)
  assert.doesNotMatch(JSON.stringify(LOCAL_PAGES).replace(/Tamil Nadu/g, ''), /Telugu|Kannada|Tamil|Hindi|regional language|vernacular/i, 'no regional-language claims')
})

test('every page is routed, listed in SITE_PAGES (sitemap, footer) and cross-linked to real pages', () => {
  const listed = new Set(SITE_PAGES.map((p) => p.path))
  for (const s of SOLUTION_SLUGS) assert.ok(listed.has(`/solutions/${s}`), s)
  for (const s of LOCAL_SLUGS) assert.ok(listed.has(`/crm/${s}`), s)
  assert.equal(SITE_PAGES.filter((p) => p.group === 'local').length, LOCAL_SLUGS.length)
  assert.match(read('components/marketing/MarketingFooter.tsx'), /pagesIn\('local'\)/)
  assert.match(read('app/solutions/[slug]/page.tsx'), /dynamicParams = false/)
  assert.match(read('app/crm/[slug]/page.tsx'), /dynamicParams = false/)
  for (const p of Object.values({ ...SOLUTION_PAGES, ...LOCAL_PAGES })) for (const r of p.related) {
    assert.ok(listed.has(r.href) || fs.existsSync(path.join(root, 'app', r.href, 'page.tsx')) , r.href)
  }
})
