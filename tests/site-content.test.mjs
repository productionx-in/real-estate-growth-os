// tests/site-content.test.mjs — Console → Website content (migration 20260127, lib/site-content): the built-in copy
// passes its own rules and is exactly what the migration seeded; links are a site path or https only; no markup; no
// unverified claims; lead sources needing setup can't be called ready; invalid stored content falls back to the
// built-in copy; the route checks role + MFA and validates; writes are role-checked and audited; pages render text.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const S = await jiti.import(path.join(root, 'lib/site-content/schema.ts'))
const { DEFAULTS } = await jiti.import(path.join(root, 'lib/site-content/defaults.ts'))
let passed = 0
const test = async (n, fn) => { await fn(); passed++; console.log(`  ✓ ${n}`) }
const clone = (p) => structuredClone(DEFAULTS[p])
console.log('SITE CONTENT')

await test('the built-in copy passes every rule, for every page', () => {
  for (const p of S.PAGE_KEYS) { const r = S.validateContent(p, DEFAULTS[p]); assert.ok(r.ok, `${p}: ${JSON.stringify(r.problems)}`); assert.deepEqual(r.content, DEFAULTS[p]) }
  for (const [p, specs] of Object.entries(S.SECTIONS)) assert.deepEqual(Object.keys(DEFAULTS[p].sections).sort(), specs.map((s) => s.key).sort(), p)
})

await test('migration 20260127 seeds exactly the built-in copy as version 1 of each page', () => {
  const sql = read('supabase/migrations/20260127_site_content.sql')
  const rows = [...sql.matchAll(/\('([a-z]+)', 1, 'published', \$seed\$(.*?)\$seed\$::jsonb/gs)].map((m) => [m[1], JSON.parse(m[2])])
  assert.deepEqual(rows.map(([k]) => k).sort(), [...S.PAGE_KEYS].sort())
  for (const [k, v] of rows) assert.deepEqual(v, JSON.parse(JSON.stringify(DEFAULTS[k])), `${k} seed differs from defaults.ts — regenerate with node scripts/site-content/print-seed.mjs`)
})

await test('links: a site path or https:// only', () => {
  for (const ok of ['/demo', '/demo?interest=consultation', '/pricing#faq', 'https://cal.example.com/re', '#faq']) assert.equal(S.isSafeHref(ok), true, ok)
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<b>x</b>', '//evil.example', 'http://example.com', 'vbscript:x', 'https://user:pw@example.com', '/demo onclick=x', '', 'mailto:a@b.c', ' javascript:alert(1)']) assert.equal(S.isSafeHref(bad), false, bad)
  const c = clone('home'); c.sections.hero.cta.href = 'javascript:alert(1)'
  const r = S.validateContent('home', c); assert.equal(r.ok, false); assert.equal(r.problems[0].path, 'sections.hero.cta.href')
  const g = clone('global'); g.walkthroughUrl = 'http://insecure.example'; assert.equal(S.validateContent('global', g).ok, false)
})

await test('text only: markup and control characters are refused; unknown sections are dropped', () => {
  const c = clone('home'); c.sections.hero.headline = '<img src=x onerror=alert(1)>'
  assert.equal(S.validateContent('home', c).ok, false)
  const d = clone('pricing'); d.sections.faq.items[0].body = 'a\u0007b'; assert.equal(S.validateContent('pricing', d).ok, false)
  const e = clone('tour'); e.sections.injected = { headline: 'x' }; e.extra = 1
  const r = S.validateContent('tour', e); assert.ok(r.ok); assert.equal(r.content.sections.injected, undefined); assert.equal(r.content.extra, undefined)
  // Pages render content as React text, never as HTML.
  for (const f of ['app/page.tsx', 'app/pricing/page.tsx', 'app/tour/page.tsx', 'app/inventory-management/page.tsx', 'components/marketing/MarketingShell.tsx', 'components/marketing/SiteLink.tsx']) assert.doesNotMatch(read(f), /dangerouslySetInnerHTML/, f)
})

await test('unverified claims are refused anywhere in the content (lib/marketing/claims.ts)', () => {
  for (const [page, edit] of [
    ['home', (c) => { c.sections.faq.items[0].body = 'Most teams are live within 48 hours.' }],
    ['pricing', (c) => { c.seo.description = 'Plans with 0% markup on WhatsApp charges for Indian real estate developers and their sales teams.' }],
    ['global', (c) => { c.announcement.text = 'Zero markup on telephony' }],
  ]) { const c = clone(page); edit(c); const r = S.validateContent(page, c); assert.equal(r.ok, false, page); assert.match(r.problems[0].message, /not been verified/) }
})

await test('lead sources that need the customer’s own account cannot be listed as ready to use', () => {
  for (const s of ['Meta lead forms', 'Google Ads', 'WhatsApp Business', '99acres', 'MagicBricks', 'Housing.com']) {
    const c = clone('home'); c.sections.sources.items.push({ title: s, body: '', href: '', label: '' })
    const r = S.validateContent('home', c); assert.equal(r.ok, false, s); assert.match(r.problems[0].path, /^sections\.sources\.items\.\d+\.title$/)
  }
})

await test('limits: SEO hard limits, items per section, required hero headline shape', () => {
  const c = clone('home'); c.seo.title = 'x'.repeat(81); assert.equal(S.validateContent('home', c).ok, false)
  const d = clone('home'); d.seo.description = 'short'; assert.equal(S.validateContent('home', d).ok, false)
  const e = clone('pricing'); e.sections.faq.items = Array.from({ length: 31 }, () => ({ title: 'Q', body: 'A' })); assert.equal(S.validateContent('pricing', e).ok, false)
  assert.equal(S.SEO_TITLE_MAX, 60); assert.equal(S.SEO_DESCRIPTION_MAX, 160)
})

await test('stored content that no longer passes falls back to the built-in copy (the website never breaks)', async () => {
  const L = await jiti.import(path.join(root, 'lib/site-content/load.ts'))
  assert.deepEqual(L.resolveContent('home', null), DEFAULTS.home)
  assert.deepEqual(L.resolveContent('home', { seo: 1 }), DEFAULTS.home)
  const bad = clone('home'); bad.sections.hero.cta.href = 'javascript:alert(1)'
  assert.deepEqual(L.resolveContent('home', bad), DEFAULTS.home)
  const good = clone('home'); good.sections.hero.headline = 'A new headline for the hero'
  assert.equal(L.resolveContent('home', good).sections.hero.headline, 'A new headline for the hero')
  assert.match(read('lib/site-content/load.ts'), /tags: \['site-content', siteContentTag\(page\)\]/)
})

await test('section toggles are detected for the audit log', () => {
  const a = clone('home'), b = clone('home'); b.sections.faq.visible = false; b.sections.hero.headline = 'Changed words here'
  assert.deepEqual(S.toggledSections(a, b), [{ key: 'faq', visible: false }])
  const g = clone('global'), h = clone('global'); h.announcement.visible = true
  assert.deepEqual(S.toggledSections(g, h), [{ key: 'announcement', visible: true }])
})

await test('route: MFA staff with the edit capability, validated, refreshes the page on publish/restore', () => {
  const r = read('app/api/platform/site-content/route.ts')
  assert.match(r, /staffActor\('siteContent'\)/); assert.match(r, /z\.discriminatedUnion\('action'/)
  assert.match(r, /revalidateTag\(siteContentTag\(p\), 'max'\)/); assert.match(r, /b\.action === 'publish' \|\| b\.action === 'rollback'\) refresh/)
  const pv = read('app/api/platform/site-content/preview/route.ts')
  assert.ok(pv.indexOf("staffActor('siteContentView')") < pv.indexOf('.enable()'), 'preview is switched on only after the staff check')
  const dal = read('lib/dal/site-content.ts')
  for (const fn of ['saveDraft', 'discardDraft', 'publish', 'rollback']) {
    const body = dal.slice(dal.indexOf(`export async function ${fn}(`)); const end = body.indexOf('\nexport ', 10)
    const src = end > 0 ? body.slice(0, end) : body
    assert.match(src, /can\(actor\.role, 'siteContent'\)/, `${fn} checks the role`); assert.match(src, /await audit\(db, actor, 'site_content\./, `${fn} is audited`)
  }
  assert.doesNotMatch(dal, /target_entity_id: page/, 'the audit target is the version row (uuid), not the page key')
  assert.match(dal, /target_entity_id: versionId/)
  // Staff previewing the home page while signed in: the home page is no longer redirected for signed-in people at all
  // (it shows "Open workspace" instead), so no draft-mode bypass is needed and the preview always renders.
  const proxySrc = read('proxy.ts')
  assert.doesNotMatch(proxySrc, /pathname === '\/'[^\n]*\n?[^\n]*select-org|\(pathname === '\/login' \|\| pathname === '\/'\)/, 'a signed-in visitor of the home page is never redirected away from it')
  assert.match(read('components/marketing/OpenWorkspaceLink.tsx'), /Open workspace/, 'signed-in visitors get an Open workspace link instead')
  assert.match(dal, /site_content\.section_toggled/); assert.match(dal, /validateContent\(page, stored\)/, 'publish re-checks the stored draft')
})

await test('capabilities: edit = Platform Owner + platform admins; read adds sales managers and auditors', async () => {
  const P = await jiti.import(path.join(root, 'lib/platform/portal.ts'))
  assert.deepEqual([...P.CAN.siteContent], ['super_admin', 'platform_admin'])
  assert.deepEqual([...P.CAN.siteContentView], ['super_admin', 'platform_admin', 'sales_manager', 'auditor'])
  const page = read('app/platform/website-content/[page]/page.tsx')
  assert.match(page, /can\(role, 'siteContentView'\)/); assert.match(page, /canEdit=\{can\(role, 'siteContent'\)\}/)
  assert.match(read('components/platform/site-content/SiteContentEditor.tsx'), /<fieldset disabled=\{!canEdit \|\| busy\}/)
})

await test('public pages read the console content and keep their canonical paths', () => {
  for (const [f, k, canon] of [['app/page.tsx', 'home', '/'], ['app/pricing/page.tsx', 'pricing', '/pricing'], ['app/tour/page.tsx', 'tour', '/tour']]) {
    const src = read(f); assert.match(src, new RegExp(`siteContent\\('${k}'\\)`), f); assert.match(src, new RegExp(`alternates: \\{ canonical: '${canon.replace('/', '\\/')}' \\}`), f)
  }
  assert.match(read('app/inventory-management/page.tsx'), /siteContent\('inventory'\)/)
  assert.match(read('components/marketing/MarketingShell.tsx'), /siteContent\('global'\)/)
})

console.log(`site-content: ${passed} passed`)
