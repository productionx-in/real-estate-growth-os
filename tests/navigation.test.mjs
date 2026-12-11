// tests/navigation.test.mjs — the shared workspace navigation (lib/navigation/nav.ts): who sees which links,
// that switched-off modules disappear, and the phone tab bar. Showing a link is not authorisation (every
// page checks on the server); these checks stop the menu offering pages a role cannot use, or losing ones it can.
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const nav = await jiti.import(path.join(root, 'lib/navigation/nav.ts'))

let passed = 0
function test(name, fn) { fn(); passed++; console.log(`  ✓ ${name}`) }
const keys = (role, type = 'developer', off = []) => nav.navGroups('acme', role, type, off).flatMap((g) => g.items.map((i) => i.key)).sort()

console.log('NAVIGATION')

test('each role keeps the pages it needs; admin pages moved into Settings (revision brief P1.5)', () => {
  const sort = (a) => [...a].sort()
  // Team, Integrations, Plan & billing, Audit log and Support access live in the Settings hub, not the rail.
  assert.deepEqual(keys('owner'), sort(['attendance', 'calculators', 'home', 'today', 'leads', 'calendar', 'visits', 'inbox', 'sales', 'partners', 'campaigns', 'routing', 'speed', 'projects', 'documents', 'performance', 'rewards', 'teams', 'analytics', 'settings', 'help']))
  assert.deepEqual(keys('admin'), keys('owner'))
  assert.deepEqual(keys('manager'), sort(['attendance', 'calculators', 'home', 'today', 'leads', 'calendar', 'visits', 'inbox', 'sales', 'partners', 'campaigns', 'routing', 'speed', 'projects', 'documents', 'performance', 'rewards', 'teams', 'analytics', 'team', 'help']))
  assert.deepEqual(keys('sales_exec'), sort(['attendance', 'calculators', 'home', 'today', 'leads', 'calendar', 'visits', 'inbox', 'performance', 'sales', 'inventory', 'help']))
  assert.deepEqual(keys('readonly'), sort(['home', 'projects', 'documents', 'analytics', 'help']))
  assert.deepEqual(keys('manager', 'channel_partner'), sort(['calculators', 'home', 'today', 'leads', 'calendar', 'visits', 'inbox', 'listings', 'sales', 'partners', 'campaigns', 'performance', 'rewards', 'teams', 'team', 'analytics', 'help']))
  assert.deepEqual(keys('owner', 'channel_partner'), sort(['calculators', 'home', 'today', 'leads', 'calendar', 'visits', 'inbox', 'listings', 'sales', 'partners', 'campaigns', 'performance', 'rewards', 'teams', 'analytics', 'settings', 'help']))
})

test('slim rail: seven places for people who run the business, everything else under More, Settings at the foot', () => {
  const g = nav.navGroups('acme', 'owner')
  assert.deepEqual(g[0].items.map((i) => i.label), ['Home', 'Today', 'Leads', 'Projects & Inventory', 'Site visits', 'Partners', 'Reports'])
  assert.equal(g[1].title, 'More'); assert.equal(g[1].collapsible, true)
  assert.deepEqual(g.at(-1).items.map((i) => i.key), ['settings', 'help']); assert.equal(g.at(-1).bottom, true)
  // Projects & Inventory stands for both sections; with Projects switched off, Inventory takes its place.
  const pi = g[0].items[3]
  assert.equal(nav.isActiveLink(pi, '/acme/inventory'), true); assert.equal(nav.isActiveLink(pi, '/acme/projects/1'), true)
  assert.equal(nav.navGroups('acme', 'owner', 'developer', ['projects'])[0].items[3].key, 'inventory')
  // Frontline: the calling desk, their leads, inventory and visits first; no Rewards, no Settings, no admin pages.
  const rep = nav.navGroups('acme', 'sales_exec')
  assert.deepEqual(rep[0].items.map((i) => i.key), ['home', 'today', 'leads', 'inventory', 'visits'])
  for (const r of ['sales_exec', 'team_lead']) for (const k of ['rewards', 'settings', 'billing', 'audit', 'support', 'integrations', 'team']) assert.ok(!keys(r).includes(k), `${r} ${k}`)
})

test('campaigns (marketing to segments) appear for owners, admins and managers only', () => {
  for (const r of ['owner', 'admin', 'manager']) for (const t of ['developer', 'channel_partner']) assert.ok(keys(r, t).includes('campaigns'), `${r} ${t}`)
  for (const r of ['sales_exec', 'team_lead', 'post_sales', 'readonly']) assert.ok(!keys(r).includes('campaigns'), r)
})

test('new roles: a team lead gets the selling pages; post-sales gets customers, bookings and documents, no pipeline tools', () => {
  const sort = (a) => [...a].sort()
  assert.deepEqual(keys('team_lead'), sort(['attendance', 'calculators', 'home', 'today', 'leads', 'calendar', 'visits', 'inbox', 'performance', 'teams', 'sales', 'inventory', 'help']))
  // Teams is listed as off by the layout while team structure is switched off: no link for anyone.
  for (const r of ['owner', 'manager', 'team_lead']) assert.ok(!nav.navGroups('acme', r, 'developer', ['teams']).flatMap((g) => g.items).some((i) => i.key === 'teams'))
  assert.deepEqual(keys('post_sales'), sort(['home', 'leads', 'calendar', 'inbox', 'sales', 'documents', 'projects', 'inventory', 'help']))
  for (const k of ['routing', 'speed', 'analytics', 'team', 'settings', 'billing', 'audit', 'support', 'integrations']) {
    assert.ok(!keys('team_lead').includes(k) && !keys('post_sales').includes(k), k)
  }
  assert.deepEqual(nav.tabLinks(nav.navGroups('acme', 'post_sales')).map((t) => t.key), ['home', 'leads', 'inbox', 'projects'])
  assert.equal(nav.canCreateLead('post_sales'), false)
})

test('Calendar is for everyone who works leads; not read-only', () => {
  for (const r of ['owner', 'admin', 'manager', 'team_lead', 'sales_exec', 'post_sales']) assert.ok(keys(r).includes('calendar'), r)
  assert.ok(!keys('readonly').includes('calendar'))
})

test('Performance (points, targets, leaderboard) is for everyone who sells; not read-only or post-sales', () => {
  for (const r of ['owner', 'admin', 'manager', 'team_lead', 'sales_exec']) assert.ok(keys(r).includes('performance'), r)
  for (const r of ['readonly', 'post_sales']) assert.ok(!keys(r).includes('performance'), r)
})

test('Settings is only offered to owners and admins; billing, audit log, support access and integrations are reached from Settings', () => {
  for (const role of ['manager', 'team_lead', 'sales_exec', 'post_sales', 'readonly']) for (const type of ['developer', 'channel_partner']) {
    for (const k of ['settings', 'billing', 'audit', 'support', 'integrations']) assert.ok(!keys(role, type).includes(k), `${role}/${type} ${k}`)
  }
  for (const type of ['developer', 'channel_partner']) for (const k of ['billing', 'audit', 'support', 'integrations']) assert.ok(!keys('owner', type).includes(k), `owner ${k} lives in Settings`)
})

test('a switched-off module hides its pages everywhere; each module is switched on its own (20260107)', () => {
  const k = keys('owner', 'developer', ['sales', 'inventory', 'analytics', 'partners', 'visits', 'documents', 'projects', 'campaigns'])
  for (const gone of ['sales', 'partners', 'visits', 'documents', 'inventory', 'analytics', 'projects', 'campaigns']) assert.ok(!k.includes(gone), gone)
  assert.ok(k.includes('leads') && k.includes('today'))
  const onlySales = keys('owner', 'developer', ['sales'])
  for (const kept of ['partners', 'visits']) assert.ok(onlySales.includes(kept), `${kept} stays when only the sales pipeline is off`)
  assert.deepEqual(nav.navGroups('acme', 'readonly', 'developer', ['inventory', 'analytics', 'sales', 'projects']).flatMap((g) => g.items).map((i) => i.key), ['home', 'documents', 'help'])
})

test('Home is first; links stay inside the workspace', () => {
  for (const role of ['owner', 'manager', 'sales_exec', 'readonly']) {
    const all = nav.navGroups('acme', role).flatMap((g) => g.items)
    assert.equal(all[0].key, 'home')
    assert.ok(all.every((i) => i.href === '/acme' || i.href.startsWith('/acme/')))
  }
})

test('active link: exact for Home, prefix for sections, never a lookalike path', () => {
  const [home, , leads] = nav.navGroups('acme', 'owner')[0].items
  assert.equal(nav.isActiveLink(home, '/acme'), true)
  assert.equal(nav.isActiveLink(home, '/acme/leads'), false)
  assert.equal(nav.isActiveLink(leads, '/acme/leads/123'), true)
  assert.equal(nav.isActiveLink(leads, '/acme/leadsx'), false)
})

test('phone tab bar: at most four, most used first, only pages the role has', () => {
  const tabs = (role, type, off) => nav.tabLinks(nav.navGroups('acme', role, type, off), role).map((t) => t.key)
  // People who sell: Today, Leads, Inventory, Visits (plus a raised + Lead in the bar).
  assert.deepEqual(tabs('sales_exec'), ['today', 'leads', 'inventory', 'visits'])
  assert.deepEqual(tabs('team_lead'), ['today', 'leads', 'inventory', 'visits'])
  assert.deepEqual(tabs('readonly'), ['home', 'projects', 'analytics'])
  assert.deepEqual(tabs('owner', 'developer', ['sales']), ['home', 'today', 'leads', 'inbox'])
})

test('adding leads by hand: everyone but read-only members', () => {
  assert.deepEqual(['owner', 'admin', 'manager', 'sales_exec', 'readonly'].map(nav.canCreateLead), [true, true, true, true, false])
})

console.log(`\nNavigation: ${passed} checks passed.`)
