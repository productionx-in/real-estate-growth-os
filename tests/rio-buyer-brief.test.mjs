// Rio's buyer brief in the WhatsApp inbox: reads a buyer's message, drafts a reply for the rep to review, never sends.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const B = jiti(path.join(root, 'lib/rio/buyer-brief.ts'))
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const MSG = 'Hi, looking for a 3 BHK in Whitefield, budget around ₹1.2 Cr. Can we visit this weekend?'

test('it reads the requirement the way the home-page illustration shows', () => {
  const n = B.extractNeeds(MSG)
  assert.deepEqual(n, { configuration: '3 BHK', location: 'Whitefield', budgetMax: 12_000_000, visit: 'this weekend' })
  assert.deepEqual(B.needsPills(n), ['3 BHK', 'Whitefield', '₹1.2 Cr', 'This weekend visit'])
})

test('budgets in lakh and crore, 2.5 BHK, two-word places and other days are read', () => {
  assert.equal(B.extractNeeds('need 2.5 bhk under 85 lakh near Hitech City').budgetMax, 8_500_000)
  assert.equal(B.extractNeeds('need 2.5 bhk under 85 lakh near Hitech City').configuration, '2.5 BHK')
  assert.equal(B.extractNeeds('need 2.5 bhk under 85 lakh near Hitech City').location, 'Hitech City')
  assert.equal(B.extractNeeds('can I see it on Saturday?').visit, 'Saturday')
  assert.equal(B.extractNeeds('Rs 95 L budget').budgetMax, 9_500_000)
})

test('nothing is made up when the buyer did not say it', () => {
  assert.deepEqual(B.extractNeeds('Hello, is this still available?'), { configuration: null, location: null, budgetMax: null, visit: null })
  assert.equal(B.extractNeeds('in general I am flexible').location, null)
  assert.equal(B.extractNeeds('I will call you on Monday about the loan').visit, null)
})

test('the offline brief and draft use only given facts: matched units, no invented price or promise', () => {
  const needs = B.extractNeeds(MSG)
  const units = [{ label: 'Tower B · 0501', project: 'Vista', price: 11_800_000 }]
  const { brief, draft } = B.composeOffline(needs, units)
  assert.match(brief, /3 BHK in Whitefield around ₹1\.2 Cr/); assert.match(brief, /this weekend/); assert.match(brief, /Vista Tower B · 0501 \(₹1\.18 Cr\)/)
  assert.match(draft, /site visit this weekend/); assert.ok(B.grounded(draft, units, needs))
  const none = B.composeOffline(needs, [])
  assert.match(none.brief, /No matching available unit/); assert.ok(!/₹\s?\d/.test(none.draft))
  assert.ok(draft.length <= 600 && brief.length <= 420)
})

test('a draft that invents a price or promises a discount is refused', () => {
  const needs = B.extractNeeds(MSG)
  assert.equal(B.grounded('We can do it for ₹95 L, special discount for you', [], needs), false)
  assert.equal(B.grounded('Flat is ₹99 L only', [], needs), false)
  assert.equal(B.grounded('Your budget of ₹1.2 Cr works for us', [], needs), true)
  assert.equal(B.grounded('Guaranteed best price', [], needs), false)
})

test('phone numbers and e-mails are removed before anything goes to a model', () => {
  const r = B.redactForModel('call me on +91 98765 43210 or asha@example.com, 3 BHK please')
  assert.ok(!/98765|asha@/.test(r)); assert.match(r, /3 BHK/)
})

test('the route is access-checked, visibility-scoped, rate-limited and never sends', () => {
  const r = read('app/api/whatsapp/conversations/[conversationId]/rio-brief/route.ts')
  assert.match(r, /authorizeOrgAccess/); assert.match(r, /requireModule\(access\.context\.orgId, 'whatsapp'\)/); assert.match(r, /getThread/); assert.match(r, /checkDistributedRateLimit/); assert.match(r, /\.strict\(\)/)
  assert.ok(!/sendReply|sendMessage|graph\.facebook/.test(r + read('lib/rio/buyer-brief-ai.ts')), 'Rio must not send')
  const ui = read('components/inbox/InboxReply.tsx')
  assert.match(ui, /Use draft/); assert.match(ui, /Nothing is sent until you send it/); assert.match(read('components/inbox/Composer.tsx'), /initialText/)
})
