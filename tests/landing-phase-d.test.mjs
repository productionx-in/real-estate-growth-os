// Phase D: the hero Before/After switch and the 3D villa masterplan. Heavy visuals must stay out of the first paint.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const D = jiti(path.join(root, 'components/marketing/visual/inventory-data.ts'))
const C = D
const I = jiti(path.join(root, 'components/marketing/visual/iso-geometry.ts'))

test('cost sheet total is base plus charges, and a corner plot costs more than the same area without the charge', () => {
  const corner = D.PLOTS.find((p) => p.cut), plain = D.PLOTS.find((p) => !p.cut && !p.parkSide)
  const t = (p) => C.sheetTotal(D.plotSheet(p))
  assert.equal(t(corner), D.plotSheet(corner).base + D.CORNER_PLC + (corner.parkSide ? D.PARK_PLC : 0))
  assert.equal(t(plain), D.plotSheet(plain).base)
  assert.match(C.inr(1234567), /₹\s?12,34,567/)
})

test('3D view: a side face is drawn only when it points at the camera, so a slab shows exactly two sides', () => {
  const box = I.parsePoints('0,0 10,0 10,10 0,10')
  const shown = box.filter((a, i) => I.faceVisible(a, box[(i + 1) % 4]))
  assert.equal(shown.length, 2)
})

test('3D view covers every plot and keeps them keyboard-operable with a text status', () => {
  const src = read('components/marketing/visual/PlotMasterplanIso.tsx')
  assert.match(src, /role="button" tabIndex=\{0\} aria-pressed/)
  assert.match(src, /onKeyDown/); assert.match(src, /LABEL\[st\]/)
  assert.match(src, /PLOTS\.map|\.\.\.PLOTS\]/)
  assert.doesNotMatch(src, /three|webgl|canvas/i)
})

test('the hero switch: Before is static, After is a lazy chunk prefetched when idle, buttons are 44px on phones', () => {
  const src = read('components/marketing/HeroBeforeAfter.tsx')
  assert.match(src, /dynamic\(loadAfter, \{ ssr: false/)
  assert.match(src, /requestIdleCallback/)
  assert.match(src, /min-h-11/)
  assert.doesNotMatch(read('components/marketing/visual/FlatPdfSheet.tsx'), /use client|onClick/)
  assert.match(read('app/page.tsx'), /<HeroBeforeAfter \/>/)
})

test('Section 5 is its own chunk: the page imports only the thin wrapper, which loads the explorer near the viewport', () => {
  const w = read('components/marketing/motion/InventoryCostBento.tsx')
  assert.match(w, /^'use client'/)
  assert.match(w, /dynamic\(\(\) => import\('@\/components\/marketing\/visual\/InventoryExplorer'\)/)
  assert.match(w, /IntersectionObserver/)
  const page = read('app/page.tsx')
  assert.doesNotMatch(page, /InventoryExplorer|PlotMasterplanIso|HeroAfterMap/)
})
