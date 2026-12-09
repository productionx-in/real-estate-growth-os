// tests/lead-date-filter.test.mjs — "Date added" filter on Leads (lib/leads/view-filters.ts, LeadDateFilter):
// presets, a month, a custom range; India-time day boundaries; URL round trip; the query gets >= and <.
// Also guards migration 20260139 (deleting a map or project no longer fails in the plot-map triggers).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const vf = await jiti.import(path.join(root, 'lib/leads/view-filters.ts'))
const seg = await jiti.import(path.join(root, 'lib/segments/segments.ts'))
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
let passed = 0
async function test(name, fn) { await fn(); passed++; console.log(`  ✓ ${name}`) }
console.log('LEAD DATE FILTER')

// 9 Dec 2026, 01:00 in India = 8 Dec 19:30 UTC (the India date is ahead of UTC).
const now = new Date('2026-12-08T19:30:00Z')

await test('dates: only real calendar days are kept; a reversed range is swapped; a range replaces a preset', () => {
  assert.deepEqual(vf.normalizeFilters({ from: '2026-02-30', to: 'x' }), {})
  assert.deepEqual(vf.normalizeFilters({ from: '2026-09-10', to: '2026-09-01' }), { from: '2026-09-01', to: '2026-09-10' })
  assert.deepEqual(vf.normalizeFilters({ created: '7d', from: '2026-09-01' }), { from: '2026-09-01' })
  assert.deepEqual(vf.normalizeFilters({ created: 'this_month' }), { created: 'this_month' })
  assert.deepEqual(vf.normalizeFilters({ created: 'toString' }), {}, 'no prototype keys')
})

await test('URL round trip keeps from/to', () => {
  const s = vf.toLeadSearch({ from: '2026-09-01', to: '2026-09-30', status: ['new'] })
  assert.match(s, /from=2026-09-01/); assert.match(s, /to=2026-09-30/)
  assert.deepEqual(vf.parseLeadSearch(Object.fromEntries(new URLSearchParams(s.slice(1)))).filters, { status: ['new'], from: '2026-09-01', to: '2026-09-30' })
})

await test('India-time days: today, yesterday, this month and last month', () => {
  assert.equal(vf.istDay(now), '2026-12-09')
  assert.deepEqual(vf.createdDays({ created: 'today' }, now), { from: '2026-12-09', to: '2026-12-09' })
  assert.deepEqual(vf.createdDays({ created: 'yesterday' }, now), { from: '2026-12-08', to: '2026-12-08' })
  assert.deepEqual(vf.createdDays({ created: 'this_month' }, now), { from: '2026-12-01', to: '2026-12-09' })
  assert.deepEqual(vf.createdDays({ created: 'last_month' }, now), { from: '2026-11-01', to: '2026-11-30' })
  assert.deepEqual(vf.createdDays({ created: 'last_month' }, new Date('2026-03-10T05:00:00Z')), { from: '2026-02-01', to: '2026-02-28' })
  assert.deepEqual(vf.monthRange('2028-02'), { from: '2028-02-01', to: '2028-02-29' })
})

await test('bounds: midnight India time, end exclusive; rolling presets unchanged', () => {
  assert.deepEqual(vf.createdBounds({ from: '2026-09-01', to: '2026-09-30' }, now), { gte: '2026-08-31T18:30:00.000Z', lt: '2026-09-30T18:30:00.000Z' })
  assert.deepEqual(vf.createdBounds({ to: '2026-09-30' }, now), { gte: undefined, lt: '2026-09-30T18:30:00.000Z' })
  assert.deepEqual(vf.createdBounds({ created: '7d' }, now), { gte: new Date(now.getTime() - 7 * 86_400_000).toISOString() })
  assert.deepEqual(vf.createdBounds({}, now), { gte: undefined, lt: undefined })
})

await test('the query gets created_at >= start and < end, inside the viewer scope', () => {
  const calls = []
  const q = new Proxy({}, { get: (_, k) => (...a) => { calls.push([k, ...a]); return q } })
  vf.applyLeadFilters(q, { from: '2026-09-01', to: '2026-09-30' }, { role: 'sales_exec', profileId: 'p1' }, now)
  assert.deepEqual(calls[0], ['eq', 'assigned_to', 'p1'], 'scope first')
  assert.ok(calls.some((c) => c[0] === 'gte' && c[1] === 'created_at' && c[2] === '2026-08-31T18:30:00.000Z'))
  assert.ok(calls.some((c) => c[0] === 'lt' && c[1] === 'created_at' && c[2] === '2026-09-30T18:30:00.000Z'))
})

await test('labels: a whole month, a range, open ends, presets; segments describe it', () => {
  assert.equal(vf.createdLabel({ from: '2026-09-01', to: '2026-09-30' }), 'Sept 2026'.replace('Sept', new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' }).format(new Date('2026-09-01T00:00:00Z'))))
  assert.match(vf.createdLabel({ from: '2026-09-03', to: '2026-09-10' }), /3 .* – 10 .* 2026/)
  assert.match(vf.createdLabel({ from: '2026-09-03' }), /^From 3 /)
  assert.match(vf.createdLabel({ to: '2026-09-10' }), /^Until 10 /)
  assert.equal(vf.createdLabel({ created: 'today' }), 'Today')
  assert.equal(vf.createdLabel({}), null)
  assert.ok(seg.describeFilters({ created: 'last_month' }).includes('Created: last month'))
})

await test('the Leads toolbar uses the date filter (presets, month, range); export reads the same filters', () => {
  const bar = read('components/leads/LeadFilterBar.tsx'), comp = read('components/leads/LeadDateFilter.tsx')
  assert.match(bar, /<LeadDateFilter/)
  assert.match(comp, /type="month"/); assert.equal((comp.match(/type="date"/g) || []).length, 2)
  assert.match(read('app/api/leads/export/route.ts'), /applyLeadFilters|parseLeadSearch/)
})

await test('20260139: deletes of plot maps and projects pass the plot-map guards', () => {
  const m = read('supabase/migrations/20260139_plot_map_delete_cascade.sql')
  for (const fn of ['guard_plot_map_shape', 'guard_plot_map_setup_request', 'guard_plot_map_support_ticket', 'guard_plot_layout']) assert.match(m, new RegExp(`FUNCTION public\\.${fn}\\(\\)`))
  assert.match(m, /TG_OP = 'DELETE' AND \(NOT EXISTS \(SELECT 1 FROM public\.plot_map_versions/)
  assert.match(m, /OLD\.status = 'preview_sent' THEN NEW\.status := 'processing'/)
  assert.match(read('app/api/plot-layouts/[layoutId]/route.ts'), /Could not delete the layout/)
})

console.log(`\nLead date filter: ${passed} checks passed.`)
