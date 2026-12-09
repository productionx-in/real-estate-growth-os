// tests/mobile-fresh.test.mjs — PR1-D, phones (390×844): a save shows up without a reload (lib/client/fresh-after-save.ts
// mounted in both layouts), a tap on the plot map is a tap until the finger travels 6 px (lib/plots/gesture.ts), actions
// that appear on hover are always visible on touch screens, and small icon buttons grow to 44 px on touch.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const F = await jiti.import(path.join(root, 'lib/client/fresh-after-save.ts'))
const G = await jiti.import(path.join(root, 'lib/plots/gesture.ts'))
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
let passed = 0
async function test(name, fn) { await fn(); passed++; console.log(`  ✓ ${name}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

console.log('MOBILE: FRESH AFTER SAVE, TAPS, TOUCH TARGETS')
const O = 'https://app.re.test'

await test('which requests count as a save', () => {
  const r = (m, u) => F.refreshesAfter(m, F.requestPath(u, O))
  assert.equal(r('PATCH', '/api/inventory/1'), true)
  assert.equal(r('post', `${O}/api/projects/9/complete`), true)
  assert.equal(r('DELETE', '/api/leads/1'), true)
  assert.equal(r('GET', '/api/inventory/1'), false, 'reads are not saves')
  assert.equal(r('POST', 'https://other.example/api/x'), false, 'other origins are not ours')
  assert.equal(r('POST', '/dashboard'), false, 'only the API')
  for (const quiet of ['/api/assistant', '/api/search', '/api/client-errors', '/api/notifications/read', '/api/push/subscribe', '/api/public/plots/x/view']) assert.equal(r('POST', quiet), false, quiet)
  assert.equal(F.bypassesHttpCache('GET', '/api/inventory'), true)
  assert.equal(F.bypassesHttpCache('GET', '/_next/static/x.js'), false)
})

await test('a successful save refreshes the screen once (batched); a failed save or a read does not; reads skip the cache', async () => {
  const calls = []
  const win = { location: { origin: O }, fetch: async (input, init) => { calls.push({ input, init }); return { ok: !String(input).includes('fail') } } }
  let refreshed = 0
  const undo = F.installFreshAfterSave(win, () => { refreshed++ }, 5)
  await win.fetch('/api/inventory/1', { method: 'PATCH', body: '{}' })
  await win.fetch('/api/inventory/2', { method: 'PATCH', body: '{}' })
  await sleep(20)
  assert.equal(refreshed, 1, 'two saves in a row: one refresh')
  await win.fetch('/api/fail', { method: 'POST' }); await sleep(20)
  assert.equal(refreshed, 1, 'a failed save changes nothing on screen')
  await win.fetch('/api/inventory?project=1'); await sleep(20)
  assert.equal(refreshed, 1)
  assert.equal(calls.at(-1).init.cache, 'no-store', 'API reads bypass the HTTP cache')
  await win.fetch('/api/inventory?project=1', { cache: 'force-cache' })
  assert.equal(calls.at(-1).init.cache, 'force-cache', 'an explicit choice is kept')
  assert.equal(calls[0].init.method, 'PATCH'); assert.equal(calls[0].init.cache, undefined, 'saves are untouched')
  undo()
  assert.equal(typeof win.fetch, 'function'); await win.fetch('/api/x', { method: 'POST' }); await sleep(20)
  assert.equal(refreshed, 1, 'uninstalled')
})

await test('mounted in the workspace and Console layouts', () => {
  for (const f of ['app/(dashboard)/[orgSlug]/layout.tsx', 'app/platform/layout.tsx']) assert.match(read(f), /<FreshAfterSave \/>/, f)
  assert.match(read('components/layout/FreshAfterSave.tsx'), /installFreshAfterSave\(window, \(\) => router\.refresh\(\)\)/)
})

await test('plot map: under 6 px of travel is a tap on the plot it started on; from 6 px it pans', () => {
  assert.equal(G.TAP_SLOP, 6)
  assert.equal(G.isPan(3, 4), false, '5 px')
  assert.equal(G.isPan(4, 4), false, '5.7 px')
  assert.equal(G.isPan(6, 0), true)
  assert.equal(G.isPan(0, -7), true)
  const src = read('components/plots/PlotMap.tsx')
  assert.match(src, /isPan\(e\.clientX - d\.x, e\.clientY - d\.y\)/)
  assert.match(src, /if \(d && !d\.moved && d\.key\) setSelected\(d\.key\)/, 'selection happens on pointer up')
  assert.match(src, /onPointerCancel=\{endDrag\} onPointerLeave=\{endDrag\}/, 'leaving or a cancelled touch never selects')
  assert.match(src, /touch-none/, 'the browser does not scroll the page under a pan')
})

await test('nothing is reachable only by hover: hover-revealed controls stay visible on touch screens', () => {
  const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.tsx') ? [path.join(d, e.name)] : [])
  const bad = []
  for (const f of [...walk('app'), ...walk('components')]) {
    for (const m of read(f).matchAll(/className="([^"]*)"/g)) {
      const c = m[1].split(/\s+/)
      const hiddenUntilHover = (c.includes('opacity-0') || c.includes('invisible')) && c.some((x) => /^group-hover:(opacity-100|visible)$/.test(x))
      if (hiddenUntilHover && !c.some((x) => /^group-focus(-within|-visible)?:/.test(x))) bad.push(`${f}: ${m[1].slice(0, 80)}`)
    }
  }
  assert.deepEqual(bad, [], 'use pointer-fine:opacity-0 (desktop only) or reveal on focus as well')
})

await test('small icon buttons grow to 44 px on touch screens', () => {
  assert.match(read('components/leads/LeadsTable.tsx'), /size-7 pointer-coarse:size-11[^"]*pointer-fine:opacity-0 group-hover:opacity-100 focus-visible:opacity-100/)
  for (const f of ['components/leads/AssignLeadDialog.tsx', 'components/inventory/InventoryForm.tsx', 'components/inventory/InventoryStatusDialog.tsx', 'components/inventory/InventoryDetailDrawer.tsx', 'components/inventory/BulkImportModal.tsx']) {
    assert.match(read(f), /size-(7|8) pointer-coarse:size-11/, f)
  }
  for (const f of ['components/ui/sheet.tsx', 'components/ui/dialog.tsx', 'components/ui/modal-shell.tsx']) {
    assert.match(read(f), /dvh/, `${f}: drawers size to the visible viewport (100dvh), not 100vh`)
    assert.doesNotMatch(read(f), /\d+vh\b/, f)
  }
})

console.log(`\nMobile: ${passed} checks passed.`)
