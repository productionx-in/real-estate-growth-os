// The short +91 walkthrough form and the six-step phone preview on the public site.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const { indianMobile, checkQuickDemo, quickDemoBody, BUSINESS_TYPES } = jiti(path.join(root, 'lib/marketing/demo-quick.ts'))
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const good = { name: 'Asha Rao', company: 'Green Acres Developers', mobile: '98765 43210', businessType: 'plotting', teamSize: '8' }

test('indianMobile accepts the ways people type a mobile number and rejects the rest', () => {
  for (const ok of ['9876543210', '98765 43210', '+91 98765-43210', '919876543210', '09876543210', '(98765) 43210']) assert.equal(indianMobile(ok), '9876543210', ok)
  for (const bad of ['', '12345', '5876543210', '98765432', '98765432101', '+1 415 555 0100', 'abcdefghij']) assert.equal(indianMobile(bad), null, bad)
})

test('the five fields are all required, with a clear message and the field to focus', () => {
  assert.equal(checkQuickDemo(good).ok, true)
  for (const [k, v, msg] of [['name', ' ', /name/i], ['company', 'x', /company/i], ['mobile', '123', /mobile/i], ['businessType', '', /describes/i], ['teamSize', '0', /team size/i], ['teamSize', '1.5', /team size/i]]) {
    const r = checkQuickDemo({ ...good, [k]: v })
    assert.equal(r.ok, false, `${k}=${v}`); assert.equal(r.field, k); assert.match(r.error, msg)
  }
})

test('the request body fits the existing /api/website/demo-request: +91 number, no e-mail, interest within its limit', () => {
  for (const b of BUSINESS_TYPES) {
    const r = checkQuickDemo({ ...good, businessType: b.id }); assert.ok(r.ok)
    const body = quickDemoBody(r.value, { formLoadTime: 1, submissionTime: 5000 })
    assert.match(body.phone, /^\+91[6-9]\d{9}$/)
    assert.match(body.phone, /^\+?[0-9 ()-]{7,20}$/, 'the API accepts it')
    assert.ok(body.interest.length <= 60); assert.ok(body.notes.length <= 1000)
    assert.equal('email' in body, false)
    assert.equal(body.companyType, b.id === 'channel_partner' ? 'channel_partner' : 'developer')
    assert.match(body.notes, new RegExp(`Business type: ${b.label.replace(/[/]/g, '\\/')}`))
  }
})

test('a link to /demo opens the modal on every public page (it is mounted once, in the shell) and keeps /demo as the fallback', () => {
  assert.match(read('components/marketing/MarketingShell.tsx'), /<DemoModalHost \/>/)
  const m = read('components/marketing/DemoModal.tsx')
  assert.match(m, /a\[href="\/demo"\]/)
  assert.match(m, /metaKey \|\| e\.ctrlKey/, 'a new-tab click still goes to /demo')
  assert.match(m, /pathname === '\/demo'/, '/demo itself shows the full form')
  assert.match(m, /<dialog/)
  assert.match(m, /website_url_hp/, 'keeps the spam trap')
})

test('the phone preview has six real steps, labelled as sample data, and stops advancing on hover, focus, choice and reduced motion', () => {
  const s = read('components/marketing/FieldSalesPreview.tsx')
  const ids = [...s.matchAll(/\{ id: '([a-z]+)', title:/g)].map((m) => m[1])
  assert.deepEqual(ids, ['today', 'filters', 'timeline', 'calling', 'rotation', 'share'])
  assert.match(s, /Sample/)
  assert.match(s, /prefers-reduced-motion/)
  assert.match(s, /onMouseEnter/); assert.match(s, /onFocusCapture/); assert.match(s, /setChosen\(true\)/)
  assert.match(read('app/page.tsx'), /<FieldSalesPreview \/>/)
})
