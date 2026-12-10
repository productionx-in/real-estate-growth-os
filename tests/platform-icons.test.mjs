import test from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const { platformOf, PLATFORMS } = jiti(path.join(root, 'components/brand/platforms.ts'))

test('names map to the right platform', () => {
  const cases = { 'Meta lead forms': 'meta', meta_ads: 'meta', 'Facebook & Instagram': 'meta', 'Google Ads lead forms': 'google', google_ads: 'google', 'WhatsApp Business': 'whatsapp', whatsapp: 'whatsapp', '99acres': '99acres', MagicBricks: 'magicbricks', 'Housing.com': 'housing', website: 'website', walk_in: 'walk_in', csv_import: 'csv' }
  for (const [text, id] of Object.entries(cases)) assert.equal(platformOf(text)?.id, id, text)
  assert.equal(platformOf('Something else'), null)
  assert.equal(platformOf(null), null)
})
test('WhatsApp Business is not mistaken for Meta', () => assert.equal(platformOf('WhatsApp Business Cloud API (Meta)')?.id, 'whatsapp'))
test('Meta, Google and WhatsApp carry a real glyph; the portals use initials (no unlicensed logo copied)', () => {
  for (const id of ['meta', 'google', 'whatsapp']) assert.ok(PLATFORMS[id].path.length > 200, id)
  for (const id of ['99acres', 'magicbricks', 'housing']) { assert.ok(!PLATFORMS[id].path); assert.ok(PLATFORMS[id].initials) }
})
