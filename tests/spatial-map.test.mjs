// tests/spatial-map.test.mjs — the selling loop around the shared plot map (lib/dal/spatial.ts, 20260115).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const S = await jiti.import(path.join(root, 'lib/dal/spatial.ts'))
let passed = 0
const test = async (n, fn) => { await fn(); passed++; console.log(`  ✓ ${n}`) }

await test('partner codes and share tokens are validated before any lookup', () => {
  assert.equal(S.cleanPartnerCode(' ab12cd34 '), 'AB12CD34')
  assert.equal(S.cleanPartnerCode('x'), null); assert.equal(S.cleanPartnerCode("1' or 1=1"), null)
  assert.equal(S.cleanShareToken('a'.repeat(43)), 'a'.repeat(43)); assert.equal(S.cleanShareToken('short'), null)
  assert.equal(S.ATTRIBUTION_DAYS, 45)
})

const fake = (rows) => {
  const log = { upserts: [], inserts: [] }
  const from = (t) => {
    const q = { _t: t, select: () => q, eq: () => q, is: () => q, order: () => q, limit: () => q, not: () => q,
      maybeSingle: async () => ({ data: rows[t] ?? null }),
      upsert: async (v) => { log.upserts.push([t, v]); return { error: null } },
      insert: async (v) => { log.inserts.push([t, v]); return { error: null } },
      update: () => q }
    return q
  }
  return { db: { from }, log }
}

await test('attribution: an unknown or inactive partner gets nothing; an unexpired lock by another broker is kept', async () => {
  assert.equal(await S.attributeToPartner(fake({ channel_partners: null }).db, { orgId: 'o', leadId: 'l', code: 'ABCDEF' }), null)
  assert.equal(await S.attributeToPartner(fake({ channel_partners: { id: 'cp1', status: 'inactive' } }).db, { orgId: 'o', leadId: 'l', code: 'ABCDEF' }), null)
  const future = new Date(Date.now() + 86_400_000).toISOString()
  const kept = fake({ channel_partners: { id: 'cp2', status: 'active' }, lead_partner_attributions: { channel_partner_id: 'cp1', locked_until: future } })
  assert.equal(await S.attributeToPartner(kept.db, { orgId: 'o', leadId: 'l', code: 'ABCDEF' }), null)
  assert.equal(kept.log.upserts.length, 0)
  const fresh = fake({ channel_partners: { id: 'cp2', status: 'active' }, lead_partner_attributions: null, leads: { assigned_to: 'p1' } })
  assert.equal(await S.attributeToPartner(fresh.db, { orgId: 'o', leadId: 'l', code: 'ABCDEF' }), 'cp2')
  const [, row] = fresh.log.upserts[0]
  assert.ok(new Date(row.locked_until) - Date.now() > 44 * 86_400_000)
})

await test('public map: ?cp and ?v are cleaned, enquiries carry them, the view beacon fires once per load', () => {
  const page = read('app/m/[token]/page.tsx')
  assert.match(page, /cleanPartnerCode\(sp\.cp\)/); assert.match(page, /cleanShareToken\(sp\.v\)/); assert.match(page, /<MapViewBeacon/)
  assert.match(read('components/plots/PlotEnquiryForm.tsx'), /cp: tracking\?\.cp, v: tracking\?\.v/)
  const route = read('app/api/public/plot-maps/[token]/enquiry/route.ts')
  assert.match(route, /const orgId = map\.orgId[\s\S]*linkLeadUnit\(db, \{ orgId, leadId, unitId,/)
  assert.match(route, /attributeToPartner\(db, \{ orgId, leadId, code \}\)/)
})

await test('workspace: buyer share links need someone who can work the lead; partner links need a manager', () => {
  assert.match(read('app/api/leads/[leadId]/map-share/route.ts'), /context\.role === 'readonly' \|\| !canWorkLead/)
  assert.match(read('app/api/plot-layouts/[layoutId]/partner-link/route.ts'), /authorizeOrgAccess\(parsed\.data\.orgId, \['owner', 'admin', 'manager'\]\)/)
})

console.log(`spatial-map: ${passed} passed`)
