// tests/console-ux-overhaul.test.mjs — Console UX pass: a short sidebar, plain wording, honest figures, tabs.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
let passed = 0
function test(name, fn) { fn(); passed++; console.log(`  ✓ ${name}`) }
console.log('CONSOLE UX OVERHAUL')

test('sidebar has at most ten entries and no page links that were folded into tabs or the Settings hub', () => {
  const layout = read('app/platform/layout.tsx')
  const hrefs = [...layout.matchAll(/\{ href: '([^']+)', label: '([^']+)'/g)].map((m) => m[2])
  const labels = new Set(hrefs)
  assert.ok(labels.size <= 10, `found ${labels.size}: ${[...labels]}`)
  for (const gone of ['Provision customer', 'Map set-ups', 'Map requests', 'Projects & plot maps', 'Rio insights', 'Audit log', 'Add-ons']) assert.ok(!labels.has(gone), gone)
})

test('every page folded into an entry still highlights that entry', () => {
  const layout = read('app/platform/layout.tsx')
  for (const p of ['/platform/provision', '/platform/projects', '/platform/email', '/platform/integrations', '/platform/pricing', '/platform/addons', '/platform/audit', '/platform/website-content']) assert.ok(layout.includes(`'${p}'`), p)
  assert.match(read('components/platform/ConsoleShell.tsx'), /item\.also/)
})

test('the top bar title is phone-only, so the page heading is not repeated on desktop', () => {
  assert.match(read('components/platform/ConsoleShell.tsx'), /font-semibold md:hidden">\{groups\.length \? pageTitle/)
})

test('navigation progress bar is mounted once in the shell, inside Suspense', () => {
  assert.match(read('components/platform/ConsoleShell.tsx'), /<Suspense fallback=\{null\}><NavProgress \/><\/Suspense>/)
})

test('activity labels are plain sentences; unknown codes still read as words', () => {
  const { describeAction, describeTarget, plural } = jiti('../lib/platform/labels.ts')
  assert.equal(describeAction('plot_map.request_sent'), 'Sent a plot map request')
  assert.ok(!/[._]/.test(describeAction('some_new.thing_happened')))
  assert.equal(describeTarget('org_subscription'), 'Subscription')
  assert.equal(plural(1, 'agency', 'agencies'), '1 agency')
  assert.equal(plural(3, 'agency', 'agencies'), '3 agencies')
})

test('dashboard figures leave demo workspaces out', () => {
  const portal = read('lib/platform/portal.ts')
  assert.match(portal, /select\('id, type, lifecycle_state, billing_hold, is_demo'\)/)
  assert.match(portal, /filter\(\(x\) => !x\.is_demo\)/)
  assert.match(portal, /\.eq\('is_demo', false\)/)
})

test('payments: heading on the page, four tabs, GST alert is plain and links to its tab, no migration numbers shown', () => {
  const page = read('app/platform/payments/page.tsx')
  assert.match(page, /<PageHeader title="Payments"/)
  for (const t of ['Plan Requests', 'Invoices', 'Gateways & GST', 'Disputes & Refunds']) assert.ok(page.includes(`'${t}'`), t)
  const c = read('components/platform/PaymentsConsole.tsx')
  assert.ok(!/<h1/.test(c))
  assert.match(c, /gst_unconfigured: 'GST details missing'/)
  assert.match(c, /tab=gateways#gst/)
  assert.match(c, /plainNote\(g\.notes\)/)
})

test('sales: a View, a Follow-up and a Stage dropdown replace the pill wall', () => {
  const s = read('app/platform/sales/page.tsx')
  assert.ok(!/FilterTabs/.test(s))
  assert.equal((s.match(/<FilterSelect label=/g) ?? []).length, 3)
})

test('plot maps: one entry with Queue / Requests / Projects tabs, defaults to All, Open Studio on every row', () => {
  const q = read('app/platform/plot-maps/page.tsx')
  assert.match(q, /show = 'all'/)
  assert.match(q, /Open Studio/)
  for (const f of [q, read('app/platform/plot-maps/requests/page.tsx'), read('app/platform/projects/page.tsx')]) assert.match(f, /<PlotMapTabs active=/)
})

test('organisations: health and type are separate labelled rows; state controls sit in a Danger zone below Details', () => {
  const l = read('app/platform/organisations/page.tsx')
  assert.match(l, />Health<\/span>/); assert.match(l, />Type<\/span>/)
  const d = read('app/platform/organisations/[orgId]/page.tsx')
  assert.ok(d.indexOf('Danger zone') > d.indexOf('<CardTitle>Details</CardTitle>'))
  assert.ok(d.indexOf('<LifecycleControl') > d.indexOf('Danger zone'))
})

test('integrations: copy buttons on the URLs; environment-variable detail sits behind Developer setup', () => {
  const i = read('app/platform/integrations/page.tsx')
  assert.match(i, /<CopyField key=\{label\}/)
  assert.match(i, /Developer setup/)
  assert.ok(i.indexOf('Developer setup') < i.indexOf('{r.name}'))
})

test('Settings hub only lists what the role may open', () => {
  const hub = read('lib/platform/settings-hub.ts')
  for (const k of ['pricingView', 'addons', 'demo', 'email', 'integrations', 'people', 'staff']) assert.match(hub, new RegExp(`can\\(role, '${k}'\\)`))
  assert.match(hub, /if \(auditReader\)/)
})

console.log(`\nConsole UX overhaul: ${passed} checks passed.`)
