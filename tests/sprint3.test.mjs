// tests/sprint3.test.mjs — spatial roadmap sprint 3: instant unit quote, no-login partner registration links.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
let passed = 0
const test = (n, fn) => { fn(); passed++; console.log(`  ✓ ${n}`) }

test('quote: inventory readers load the unit and the workspace charges; sending to a buyer needs someone who can work the lead', () => {
  assert.match(read('app/api/inventory/[inventoryId]/quote/route.ts'), /authorizeInventoryAccess\(inventoryId\)/)
  const q = read('app/api/leads/[leadId]/quote/route.ts')
  assert.match(q, /context\.role === 'readonly' \|\| !canWorkLead/)
  assert.match(q, /\.eq\('id', parsed\.data\.unitId\)\.eq\('org_id', context\.orgId\)/, 'the unit must be in the lead’s workspace')
  assert.match(q, /linkLeadUnit\(sdb, \{ orgId: context\.orgId, leadId, unitId: unit\.id, source: 'rep' \}\)/)
  assert.match(read('components/inventory/UnitQuoteDialog.tsx'), /costSheet\(\{/)
})

test('partner registration: workspace and partner come from the code only; strict body, honeypot, rate limits; first partner keeps the buyer', () => {
  const r = read('app/api/public/broker/[code]/route.ts')
  assert.match(r, /\}\)\.strict\(\)/)
  assert.match(r, /if \(b\.website\) return/)
  assert.match(r, /broker:ip:/); assert.match(r, /broker:code:/)
  assert.match(r, /const orgId = partner\.orgId \/\/ from the code only/)
  // A repeat buyer (phone + project) is checked across every live lead, atomically: another partner's credit is kept.
  assert.match(r, /claim_partner_attribution/); assert.match(r, /p_receipt: true/)
  assert.match(r, /\.from\('projects'\)\.select\('id, name'\)\.eq\('id', b\.project\)\.eq\('org_id', orgId\)/)
  assert.match(read('proxy.ts'), /\^\\\/b\\\/\[A-Za-z0-9\]\{6,12\}\$/)
  assert.match(read('app/api/sales/channel-partners/[id]/link/route.ts'), /authorizeOrgAccess\(parsed\.data\.orgId, \['owner', 'admin', 'manager'\]\)/)
})
console.log(`sprint3: ${passed} passed`)
