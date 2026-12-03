// tests/research-console.test.mjs — Console → Research & client data (migration 20260128, lib/research, lib/dal/research):
// filters validate and fall back safely; no personal-data column can be selected or exported; CSV exports carry a BOM
// and escape formulas; research status needs both sides; the permission matrix (Platform Owner always, others by grant,
// export needs view); routes authenticate before doing anything; consent is owner-only; the UI and nav are gated.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const S = await jiti.import(path.join(root, 'lib/research/schema.ts'))
const { toCsv } = await jiti.import(path.join(root, 'lib/utils/csv.ts'))
const R = await jiti.import(path.join(root, 'lib/dal/research.ts'))
let passed = 0
const test = async (n, fn) => { await fn(); passed++; console.log(`  ✓ ${n}`) }
console.log('RESEARCH CONSOLE')

await test('lead filters: lists split on commas, unknown values are refused, bad sort/page fall back', () => {
  const f = S.LeadFilters.parse({ source: 'meta_ads,99acres', budgetBand: '1cr_2cr', sort: 'drop table', dir: 'sideways', page: '-3' })
  assert.deepEqual(f.source, ['meta_ads', '99acres']); assert.deepEqual(f.budgetBand, ['1cr_2cr'])
  assert.equal(f.sort, 'created_on'); assert.equal(f.dir, 'desc'); assert.equal(f.page, 1)
  assert.equal(S.LeadFilters.safeParse({ source: 'email' }).success, false)
  assert.equal(S.LeadFilters.safeParse({ org: 'not-a-uuid' }).success, false)
  assert.equal(S.LeadFilters.safeParse({ from: '2026-05-01', to: '2026-04-01' }).success, false, 'from after to')
  assert.equal(S.LeadFilters.safeParse({ from: '01/04/2026' }).success, false)
  assert.equal(S.LeadFilters.parse({ corridor: '   ' }).corridor, undefined)
  assert.equal(S.LeadFilters.safeParse({ corridor: 'x'.repeat(81) }).success, false)
  const c = S.ClientFilters.parse({ research: 'hack', sort: 'owner_email' })
  assert.equal(c.research, 'any'); assert.equal(c.sort, 'name')
})

await test('every lead source the spec lists can be filtered on, with its label', () => {
  for (const k of ['meta_ads', 'google_ads', '99acres', 'magicbricks', 'housing', 'website', 'referral', 'walk_in']) assert.ok(S.LEAD_SOURCES[k], k)
  assert.match(S.LEAD_SOURCES.referral, /Channel Partner/)
  for (const k of ['plot', 'villa', 'flat']) assert.ok(S.PROPERTY_TYPES[k], k)
})

await test('no personal-data column can be selected, sorted or exported', () => {
  for (const col of S.RESEARCH_COLUMNS) assert.ok(!S.PERSONAL_DATA.test(col), col)
  for (const col of S.LEAD_SORTS) assert.ok(!S.PERSONAL_DATA.test(col), col)
  for (const bad of ['name', 'email', 'phone', 'phone_e164', 'notes', 'custom_fields', 'id', 'lead_id', 'assigned_to', 'source_metadata']) assert.ok(S.PERSONAL_DATA.test(bad), bad)
  const headers = Object.keys(S.researchCsvRow(Object.fromEntries(S.RESEARCH_COLUMNS.map((c) => [c, 'x']))))
  assert.equal(headers.length, S.RESEARCH_COLUMNS.length)
  assert.ok(!headers.some((h) => /name|phone|e-?mail|note/i.test(h)), headers.join())
  // The DAL selects exactly these columns from the view, and nothing else reads research_leads.
  const dal = read('lib/dal/research.ts')
  assert.match(dal, /from\('research_leads'\)\.select\(RESEARCH_COLUMNS\.join\(', '\)/)
  assert.ok(!/select\('\*'\)/.test(dal))
  const users = fs.readdirSync(path.join(root, 'lib'), { recursive: true }).filter((f) => String(f).endsWith('.ts'))
    .filter((f) => read(path.join('lib', String(f))).includes("'research_leads'")).map(String)
  assert.deepEqual(users, ['dal/research.ts'])
})

await test('CSV: readable labels, formula cells escaped, BOM on export', () => {
  const row = S.researchCsvRow({ research_id: 'abc', client_name: '=HYPERLINK("x")', client_type: 'agency', lead_source: 'meta_ads', property_type: 'plot', configuration: '3BHK', area_band: '200_500', budget_band: '1cr_2cr', facing: 'East', corridor: 'Kokapet', city: 'Hyderabad', stage: 'site_visited', response_band: 'under_5m', site_visit: 'visited', created_on: '2026-04-01' })
  assert.equal(row['Lead source'], 'Meta Ads'); assert.equal(row['Budget band'], '₹1 – 2 Cr'); assert.equal(row['Client type'], 'Agency')
  const csv = toCsv([row])
  assert.match(csv, /'=HYPERLINK/, 'formula escaped')
  assert.match(read('lib/dal/research.ts'), /csv: '﻿' \+ toCsv/, 'BOM for Excel / Google Sheets')
})

await test('research status needs both sides', () => {
  assert.equal(S.researchStatus({ research_opt_in: true, research_agreement_ref: 'AGR-1' }).key, 'active')
  assert.equal(S.researchStatus({ research_opt_in: true, research_agreement_ref: null }).key, 'owner_only')
  assert.equal(S.researchStatus({ research_opt_in: false, research_agreement_ref: 'AGR-1' }).key, 'agreement_only')
  assert.equal(S.researchStatus({ research_opt_in: false, research_agreement_ref: null }).key, 'off')
})

await test('the audit summary keeps filters but never pages or empty lists', () => {
  assert.deepEqual(S.filterSummary({ source: ['meta_ads'], stage: [], page: 3, corridor: undefined, sort: 'city' }), { source: ['meta_ads'], sort: 'city' })
})

// A fake database: the grants table answers from `caps`; anything else records what was asked.
function fakeDb(caps = []) {
  const calls = []
  const chain = (table) => {
    const q = { table, filters: [] }
    const self = {
      select: () => self, eq: (k, v) => { q.filters.push([k, v]); return self }, is: () => self, in: () => self, order: () => self,
      maybeSingle: async () => ({ data: null }), range: async () => ({ data: [], count: 0 }),
      insert: async (row) => { calls.push(['insert', table, row]); return { error: null } },
      then: (res) => res({ data: table === 'platform_staff_capabilities' ? caps.map((c) => ({ capability: c })) : [], error: null }),
    }
    calls.push(['from', table]); return self
  }
  return { from: chain, rpc: async () => ({ error: null }), calls }
}

await test('permissions: the Platform Owner always; others only by grant; export needs view too', async () => {
  assert.deepEqual(await R.researchAccess(fakeDb(), { userId: 'u', role: 'super_admin' }), { view: true, export: true })
  for (const role of ['platform_admin', 'sales_manager', 'sales_rep', 'finance_admin', 'support_agent', 'auditor']) {
    assert.deepEqual(await R.researchAccess(fakeDb(), { userId: 'u', role }), { view: false, export: false }, role)
  }
  assert.deepEqual(await R.researchAccess(fakeDb(['researchDataView']), { userId: 'u', role: 'auditor' }), { view: true, export: false })
  assert.deepEqual(await R.researchAccess(fakeDb(['researchDataExport']), { userId: 'u', role: 'auditor' }), { view: false, export: false }, 'export alone is not usable')
  assert.deepEqual(await R.researchAccess(fakeDb(['researchDataView', 'researchDataExport']), { userId: 'u', role: 'auditor' }), { view: true, export: true })
})

await test('without a grant nothing is read; grants and agreements are Platform Owner only', async () => {
  const db = fakeDb()
  const sm = { userId: 'u', role: 'sales_manager' }
  assert.equal((await R.listResearchLeads(db, sm, {})).status, 403)
  assert.equal((await R.exportResearchLeads(db, sm, {})).status, 403)
  assert.equal((await R.listClients(db, sm, {})).status, 403)
  assert.equal((await R.exportClients(db, sm, {})).status, 403)
  assert.ok(!db.calls.some(([, t]) => t === 'research_leads' || t === 'platform_client_directory'), 'nothing read before the permission check')
  assert.equal((await R.setGrant(db, { userId: 'u', role: 'platform_admin' }, 'x', 'researchDataView', true)).status, 403)
  assert.equal((await R.setAgreement(db, { userId: 'u', role: 'platform_admin' }, '00000000-0000-4000-8000-000000000000', 'AGR-1')).status, 403)
  assert.deepEqual([...(await R.listGrants(db, sm)).keys()], [])
})

await test('routes: staff MFA first, then the data layer; consent is owner-only; bodies are validated', () => {
  const api = read('app/api/platform/research/route.ts')
  assert.ok(api.indexOf("staffActor('dashboard')") < api.indexOf('listResearchLeads(a.db'), 'auth before data')
  assert.match(api, /'Cache-Control': 'private, no-store'/)
  for (const f of ['app/api/platform/research/agreement/route.ts', 'app/api/platform/staff/research-access/route.ts']) {
    const s = read(f)
    assert.match(s, /staffActor\('staff'\)/, f); assert.match(s, /safeParse/, f)
  }
  const consent = read('app/api/settings/research-consent/route.ts')
  assert.ok(consent.indexOf("authorizeOrgAccess(parsed.data.orgId, ['owner'])") > 0 && consent.indexOf('authorizeOrgAccess') < consent.indexOf('setResearchConsent('))
  assert.match(read('lib/dal/research-consent.ts'), /member\.role !== 'owner'/)
})

await test('migration: consent needs both sides, trigger guard, server-only grants, k-anonymity, salted IDs', () => {
  const sql = read('supabase/migrations/20260128_research_consent.sql')
  assert.match(sql, /research_opt_in BOOLEAN NOT NULL DEFAULT false/)
  assert.match(sql, /o\.research_opt_in AND o\.research_agreement_ref IS NOT NULL AND NOT o\.is_demo/)
  assert.match(sql, /BEFORE INSERT OR UPDATE ON public\.organisations/)
  assert.match(sql, /corridor_n < 5 THEN 'Other'/); assert.match(sql, /city_n < 5 THEN 'Other'/)
  assert.match(sql, /md5\(/)
  for (const rel of ['research_leads', 'platform_client_directory', 'platform_staff_capabilities', 'research_salt']) {
    assert.match(sql, new RegExp(`REVOKE ALL ON (TABLE )?public\\.${rel} FROM PUBLIC, anon, authenticated`), rel)
  }
  for (const fn of ['set_research_owner_consent', 'set_research_agreement']) assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon, authenticated`), fn)
})

await test('UI: page 404s without access, nav entry follows the same check, export link only with export, tokens only', () => {
  const page = read('app/platform/research/page.tsx')
  assert.ok(page.indexOf('if (!can.view) notFound()') < page.indexOf('listClients('))
  assert.match(page, /can\.export\s*\n?\s*\?/)
  assert.match(read('app/platform/layout.tsx'), /research\.view \? \[\{ href: '\/platform\/research'/)
  assert.match(read('app/platform/staff/page.tsx'), /ResearchAccessSwitches/)
  const settings = read('app/(dashboard)/[orgSlug]/settings/organization/page.tsx')
  assert.match(settings, /role === 'owner'\s*\n?\s*\? <ResearchConsentSwitch/)
  for (const f of ['app/platform/research/page.tsx', 'components/platform/research/ResearchClient.tsx', 'components/settings/ResearchConsentSwitch.tsx']) {
    assert.ok(!/\b(bg|text|border)-(red|blue|green|gray|slate|amber|emerald|zinc)-\d/.test(read(f)), f)
  }
  assert.match(read('CLAUDE.md'), /Sole exception: Console → Research/)
})

console.log(`\n${passed} passed`)
