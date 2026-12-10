// ALERT_EMAIL overrides where Platform Owner alerts go; unset/invalid falls back to the owners' own addresses.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createJiti } from 'jiti'
const jiti = createJiti(import.meta.url, { alias: { '@': new URL('..', import.meta.url).pathname.replace(/\/$/, '') } })
const { alertRecipients: r } = jiti('../lib/email/alert-recipients.ts')
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const owners = ['info@productionx.in', 'fin@productionx.in']
assert.deepEqual(r(owners, {}), owners, 'unset → owners')
assert.deepEqual(r(owners, { ALERT_EMAIL: '' }), owners, 'empty → owners')
assert.deepEqual(r(owners, { ALERT_EMAIL: 're@productionx.in' }), ['re@productionx.in'], 'override replaces owners')
assert.deepEqual(r(owners, { ALERT_EMAIL: ' re@productionx.in , Ops@x.in,re@PRODUCTIONX.in ' }), ['re@productionx.in', 'Ops@x.in'], 'trimmed, comma list, de-duplicated')
assert.deepEqual(r(owners, { ALERT_EMAIL: 'not-an-address' }), owners, 'invalid → owners, never silently dropped')
assert.deepEqual(r(owners, { ALERT_EMAIL: 'bad, re@productionx.in' }), ['re@productionx.in'], 'invalid entries skipped')
assert.deepEqual(r([], {}), [], 'no owners and no override → nobody (callers already log this)')
for (const f of ['lib/email/service.ts', 'lib/payments/monitoring.ts']) assert.match(read(f), /alertRecipients\(/, `${f} uses the override`)
assert.match(read('docs/operations/ENVIRONMENT.md'), /ALERT_EMAIL/)
console.log('Alert e-mail recipient: 9 checks passed.')
