// tests/reports-and-export.test.mjs — PR 8: report date ranges (IST days), the MIS pack, the owner-only workspace
// backup (allowlisted tables, secrets dropped, a valid ZIP) and the bulk lead export limited to management.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const R = await jiti.import(path.join(root, 'lib/reports/range.ts'))
const C = await jiti.import(path.join(root, 'lib/reports/csv.ts'))
const Z = await jiti.import(path.join(root, 'lib/export/zip.ts'))
const W = await jiti.import(path.join(root, 'lib/export/workspace.ts'))
const P = await jiti.import(path.join(root, 'lib/auth/permissions.ts'))
let passed = 0
const test = async (n, fn) => { await fn(); passed++; console.log(`  ✓ ${n}`) }

// 2 Dec 2026, 01:00 IST = 1 Dec 19:30 UTC: "today" in India has already started.
const now = new Date('2026-12-01T19:30:00Z')

await test('ranges: Today and This quarter start at India midnight; FY quarters', () => {
  assert.equal(R.resolveRange({ range: 'today' }, now).from.toISOString(), '2026-12-01T18:30:00.000Z')
  assert.equal(R.resolveRange({ range: 'quarter' }, now).from.toISOString(), '2026-09-30T18:30:00.000Z') // 1 Oct IST
  assert.equal(R.quarterStart(new Date('2026-05-10T00:00:00Z')).toISOString(), '2026-03-31T18:30:00.000Z') // Q1 = Apr
  assert.equal(R.resolveRange({ range: 'all' }, now).from, null)
  assert.equal(R.resolveRange({ range: '7d' }, now).key, '7d')
})

await test('ranges: custom is inclusive India days; bad, reversed, future or too long falls back to 30 days', () => {
  const r = R.resolveRange({ range: 'custom', from: '2026-04-01', to: '2026-06-30' }, now)
  assert.equal(r.from.toISOString(), '2026-03-31T18:30:00.000Z'); assert.equal(r.to.toISOString(), '2026-06-30T18:29:59.999Z')
  assert.equal(R.rangeQuery(r), 'range=custom&from=2026-04-01&to=2026-06-30'); assert.equal(R.rangeSlug(r), '2026-04-01_2026-06-30')
  for (const bad of [{ from: '2026-06-30', to: '2026-04-01' }, { from: '2026-02-30', to: '2026-03-01' }, { from: '2026-12-01', to: '2026-12-09' }, { from: '2020-01-01', to: '2026-01-01' }, { from: "1' or 1=1", to: '2026-01-01' }]) {
    assert.equal(R.resolveRange({ range: 'custom', ...bad }, now).key, '30d', JSON.stringify(bad))
  }
  assert.equal(R.resolveRange({ range: 'nonsense' }, now).key, '30d')
})

await test('MIS pack: header with totals, then every report as a titled section; formulas escaped', () => {
  const c = { totals: { leads: 3, contacted: 2, visited: 1, booked: 1, value: 5000000 }, funnel: [{ label: 'Enquiries', count: 3, fromPrevious: null, fromTop: null }],
    sources: [{ source: '=HYPERLINK("x")', leads: 3, contacted: 2, visited: 1, booked: 1, value: 5000000, bookingRate: 33 }], people: [], daily: [{ day: '2026-12-01', leads: 3 }] }
  const csv = C.misCsv(c, new Map(), { org: 'Skyline', range: 'Last 30 days', generatedAt: '2 Dec 2026' })
  for (const s of ['MIS report,Skyline', 'Leads created,3', 'Booking value (INR),5000000', '\r\nFunnel\r\n', '\r\nSources\r\n', '\r\nTeam\r\n', '\r\nNew leads per day\r\n']) assert.ok(csv.includes(s), s)
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`), 'formula escaped')
})

await test('zip: a valid archive whose entries inflate back to the original bytes', () => {
  const zip = Z.zipFiles([{ name: 'a.csv', data: 'x,y\r\n1,2\r\n' }, { name: 'b.json', data: JSON.stringify({ ok: true }) }], new Date('2026-12-02T10:00:00Z'))
  assert.equal(zip.readUInt32LE(0), 0x04034b50)
  const eocd = zip.length - 22
  assert.equal(zip.readUInt32LE(eocd), 0x06054b50); assert.equal(zip.readUInt16LE(eocd + 10), 2)
  const nameLen = zip.readUInt16LE(26), packed = zip.readUInt32LE(18)
  assert.equal(zip.subarray(30, 30 + nameLen).toString(), 'a.csv')
  const raw = inflateRawSync(zip.subarray(30 + nameLen, 30 + nameLen + packed))
  assert.equal(raw.toString(), 'x,y\r\n1,2\r\n'); assert.equal(Z.crc32(raw), zip.readUInt32LE(14))
  assert.equal(Z.crc32(Buffer.from('123456789')), 0xcbf43926)
  assert.throws(() => Z.zipFiles([{ name: '../evil', data: '' }]))
})

await test('backup: allowlist only; credential tables never; secret-looking columns dropped', () => {
  const tables = W.EXPORT_TABLES.map((t) => t.table)
  for (const t of ['leads_all', 'lead_activities', 'projects', 'inventory_items', 'bookings', 'site_visits', 'channel_partners']) assert.ok(tables.includes(t), t)
  for (const t of ['integration_connections', 'developer_api_keys', 'webhook_subscriptions', 'calendar_feeds', 'org_invitations', 'lead_map_shares', 'demo_access', 'support_access_grants', 'payment_gateway_configs', 'platform_users']) assert.ok(!tables.includes(t), t)
  assert.deepEqual(W.stripSecrets([{ id: 1, share_token: 'x', api_key: 'k', password_hash: 'h', name: 'n' }]), [{ id: 1, name: 'n' }])
  assert.match(W.toCsv([{ a: '=1+1', b: { n: 1 } }]), /'=1\+1/)
})

await test('backup route: owner only, rate-limited, audited, private bucket, short signed link', () => {
  const r = read('app/api/settings/export/route.ts')
  assert.match(r, /authorizeOrgAccess\(orgId, \['owner'\]\)/); assert.match(r, /canExportWorkspace/)
  assert.match(r, /checkDistributedRateLimit\(\{ key: `workspace-export:\$\{orgId\}`, limit: 3/)
  assert.match(r, /auditMember\(request, access\.context, orgId, 'workspace\.exported'/)
  const d = read('lib/dal/workspace-export.ts')
  assert.match(d, /SIGNED_SECONDS = 600/); assert.match(d, /`\$\{orgId\}\/backup\.zip`/); assert.match(d, /\.eq\('org_id', orgId\)/)
  assert.match(read('supabase/migrations/20260123_workspace_exports.sql'), /'workspace-exports', false/)
  assert.equal(P.canExportWorkspace('owner'), true)
  for (const role of ['admin', 'manager', 'sales_exec', 'readonly']) assert.equal(P.canExportWorkspace(role), false, role)
})

await test('lead export: owners, admins and managers only, on the server and the button', () => {
  for (const role of ['owner', 'admin', 'manager']) assert.equal(P.canBulkExportLeads(role), true, role)
  for (const role of ['sales_exec', 'team_lead', 'readonly', 'post_sales', null]) assert.equal(P.canBulkExportLeads(role), false, String(role))
  const r = read('app/api/leads/export/route.ts')
  assert.match(r, /!canBulkExportLeads\(membership\.role as MemberRole\)/); assert.match(r, /lead-export:/)
  assert.match(read('app/(dashboard)/[orgSlug]/leads/page.tsx'), /canBulkExportLeads\(role\) && hasLeads && <ExportLeadsButton/)
})

await test('reports page and CSV route use the same range; MIS print page hides app chrome', () => {
  assert.match(read('app/(dashboard)/[orgSlug]/analytics/page.tsx'), /resolveRange\(sp, now\)/)
  const route = read('app/api/reports/catalogue/route.ts')
  assert.match(route, /resolveRange\(q\.data\)/); assert.match(route, /'report\.mis_exported'/)
  assert.match(route, /authorizeOrgAccess\(orgId, \['owner', 'admin', 'manager', 'readonly'\]\)/)
  assert.match(read('app/(dashboard)/[orgSlug]/analytics/mis/page.tsx'), /leadScopeOf\(role\) !== 'all'/)
  assert.match(read('app/(dashboard)/[orgSlug]/layout.tsx'), /contents print:hidden/)
})

console.log(`reports-and-export: ${passed} passed`)
