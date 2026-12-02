// tests/sales-lead-scope.test.mjs — sales records (bookings, blockings, deals, site visits) are created or changed only
// for leads the caller can work (lib/auth/permissions.ts canWorkLead), never just on the org-level role.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

const auth = read('lib/sales/auth.ts')
assert.match(auth, /export async function authorizeSalesLead\(orgId: string, leadId: unknown\)/)
assert.match(auth, /const lead = await authorizeLeadAccess\(leadId\)/, 'uses the central lead access check')
assert.match(auth, /lead\.context\.lead\.org_id !== orgId\) return NextResponse\.json\(\{ error: 'Lead not found' \}, \{ status: 404 \}\)/, 'the lead must be in the same organisation')
assert.match(auth, /if \(!canWorkLead\(lead\.context\.viewer, lead\.context\.lead\)\)/, 'the caller must be able to work the lead')
assert.match(auth, /export async function authorizeSalesRecordLead\(orgId: string, table: 'deals' \| 'site_visits', id: unknown\)/)
assert.match(auth, /\.eq\('id', id\)\.eq\('org_id', orgId\)/, 'record looked up inside the organisation')

const postOf = (src) => src.slice(src.indexOf('export async function POST'), src.indexOf('export async function PATCH') > 0 ? src.indexOf('export async function PATCH') : undefined)
for (const r of ['bookings', 'blockings', 'deals', 'site-visits']) {
  const src = read(`app/api/sales/${r}/route.ts`)
  const post = postOf(src)
  const scope = post.indexOf('authorizeSalesLead(auth.context.orgId, body.leadId)')
  assert.ok(scope > 0, `${r} POST checks the lead`)
  assert.ok(scope < post.indexOf('const result = await'), `${r} POST checks the lead before creating anything`)
}
for (const [r, t] of [['deals', 'deals'], ['site-visits', 'site_visits']]) {
  const src = read(`app/api/sales/${r}/route.ts`)
  const patch = src.slice(src.indexOf('export async function PATCH'))
  const scope = patch.indexOf(`authorizeSalesRecordLead(auth.context.orgId, '${t}', body.id)`)
  assert.ok(scope > 0 && scope < patch.search(/await update\w+\(/), `${r} PATCH checks the record's lead before updating`)
}
console.log('✓ sales-lead-scope: bookings, blockings, deals and site visits are lead-scoped')
