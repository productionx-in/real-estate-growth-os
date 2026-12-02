// tests/milestones.test.mjs — booking payment schedules (lib/sales/milestones.ts, 20260117).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const M = await jiti.import(path.join(root, 'lib/sales/milestones.ts'))
let passed = 0
const test = (n, fn) => { fn(); passed++; console.log(`  ✓ ${n}`) }

test('standard plan adds up to 100% and amounts always add up to the total', () => {
  assert.equal(M.planProblem(M.STANDARD_PLAN), null)
  for (const total of [13741650, 999999, 1, 0, 87654321.5]) {
    const a = M.scheduleAmounts(total, M.STANDARD_PLAN)
    assert.equal(a.reduce((x, y) => x + y, 0), Math.round(total))
  }
})
test('plan problems are explained', () => {
  assert.match(M.planProblem([{ name: 'A', stage: 'custom', pct: 60 }]), /60%/)
  assert.match(M.planProblem([]), /at least one/)
  assert.match(M.planProblem([{ name: ' ', stage: 'custom', pct: 100 }]), /name/)
})
test('balance counts paid amounts (or the milestone amount) and demanded separately', () => {
  const b = M.balance([{ status: 'paid', amount: 100, paid_amount: 90 }, { status: 'demanded', amount: 200, paid_amount: null }, { status: 'pending', amount: 700, paid_amount: null }], 1000)
  assert.deepEqual(b, { paid: 90, demanded: 200, balance: 910, pctPaid: 9 })
})
test('server-only table; API needs a sales role that can work the lead; bookings checked against lead and workspace', () => {
  const sql = read('supabase/migrations/20260117_booking_milestones.sql')
  assert.match(sql, /REVOKE ALL ON public\.booking_milestones FROM PUBLIC, anon, authenticated/)
  assert.match(sql, /booking belongs to another organisation/)
  const api = read('app/api/leads/[leadId]/milestones/route.ts')
  assert.match(api, /!canWriteSales\(context\.role\) \|\| !canWorkLead\(context\.viewer, context\.lead\)/)
  assert.match(api, /requireModule\(context\.orgId, 'sales'\)/)
  const dal = read('lib/dal/milestones.ts')
  assert.match(dal, /\.eq\('id', i\.bookingId\)\.eq\('org_id', i\.orgId\)\.eq\('lead_id', i\.leadId\)/)
  assert.match(dal, /\.eq\('id', m\.booking_id\)\.eq\('org_id', i\.orgId\)\.eq\('lead_id', i\.leadId\)/)
})
console.log(`milestones: ${passed} passed`)
