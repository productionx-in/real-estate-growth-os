// The capability explorer on /features and the app-style home page (tour window + dock).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const { CAPABILITIES } = jiti(path.join(root, 'lib/marketing/capabilities.ts'))
const { CAPABILITY_GROUPS } = jiti(path.join(root, 'lib/marketing/capability-groups.ts'))
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const SHOWN = ['in_production', 'available', 'needs_setup', 'partial']

test('every publishable capability is in exactly one explorer group, and nothing unpublishable is', () => {
  const seen = new Map()
  for (const g of CAPABILITY_GROUPS) for (const id of g.ids) { assert.ok(CAPABILITIES[id], id); assert.ok(!seen.has(id), `${id} is in two groups`); seen.set(id, g.id) }
  for (const c of Object.values(CAPABILITIES)) if (SHOWN.includes(c.status)) assert.ok(seen.has(c.id), `${c.id} has no group`)
  for (const g of CAPABILITY_GROUPS) for (const id of g.ids) assert.notEqual(CAPABILITIES[id].status, 'not_available', `${id} is not available and must not be listed`)
})

test('the explorer keeps every item in the HTML, is keyboard-operable and labels what each one needs', () => {
  const src = read('components/marketing/CapabilityExplorer.tsx')
  assert.match(src, /^'use client'/); assert.match(src, /role="tablist"/); assert.match(src, /role="tabpanel"/); assert.match(src, /hidden=\{!on\}/); assert.match(src, /ArrowDown/); assert.match(src, /aria-pressed/)
  for (const w of ['Ready to use', 'Connect your account', 'Partial', 'What it needs']) assert.ok(src.includes(w), w)
  assert.match(read('app/features/page.tsx'), /<CapabilityExplorer groups=\{groups\}/)
})

test('home page: the tour is one window, the dock links to real sections, and the demo button keeps the modal path', () => {
  const page = read('app/page.tsx'), tour = read('components/marketing/HomeTour.tsx'), dock = read('components/marketing/HomeDock.tsx')
  assert.match(page, /<HomeTour tabs=/)
  for (const id of ['rio', 'inventory', 'partners', 'phone']) assert.ok(page.includes(`id: '${id}'`), id)
  assert.match(tour, /hidden=\{!on\}/); assert.match(tour, /\{on \? t\.node : null\}/); assert.match(tour, /role="tablist"/)
  const ids = [...page.matchAll(/<HomeDock items=\{\[([^\]]*)\]/g)][0][1].match(/id: '([a-z]+)'/g).map((m) => m.slice(5, -1))
  for (const id of ids) assert.match(page, new RegExp(`id="${id}"`), `home page has #${id}`)
  assert.match(dock, /aria-label="On this page"/); assert.match(dock, /href="\/demo" prefetch=\{false\}/)
  assert.ok(!/aria-labelledby="(rio|inventory|partners|phone)-heading"/.test(page), 'the four long sections are folded into the tour')
})
