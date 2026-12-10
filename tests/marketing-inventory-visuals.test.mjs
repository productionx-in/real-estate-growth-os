// The landing inventory preview: a real floor plate and a landscaped masterplan, both wired to the cost sheet.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const D = jiti(path.join(root, 'components/marketing/visual/inventory-data.ts'))
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

test('every floor has four flats with unique ids, and the cost sheet adds up', () => {
  const seen = new Set()
  for (const fl of D.FLOORS) {
    const flats = D.flatsOn(fl); assert.equal(flats.length, 4)
    for (const f of flats) { assert.ok(!seen.has(f.id)); seen.add(f.id); const s = D.flatSheet(f); assert.equal(s.base, f.sqft * D.SAMPLE_RATE_SQFT); assert.ok(s.extras.every(([, v]) => v > 0)) }
  }
})

test('plots: unique, inside the sheet, clear of the roads, with real Sq.Yds and angled corners at the junction', () => {
  assert.equal(D.PLOTS.length, 12)
  assert.equal(new Set(D.PLOTS.map((p) => p.id)).size, 12)
  for (const p of D.PLOTS) {
    assert.ok(p.x >= 0 && p.x + p.w <= 560 && p.y >= 0 && p.y + p.d <= 320, p.id)
    if (p.row === 'N') assert.equal(p.y + p.d, D.ROAD_TOP, p.id); else assert.equal(p.y, D.ROAD_BOTTOM, p.id)
    assert.ok(!(p.x < 308 && p.x + p.w > 260), `${p.id} sits on the 30 ft road`)
    assert.equal(D.plotSqYd(p), Math.round((D.ft(p.w) * D.ft(p.d)) / 9))
    assert.equal(D.plotPoints(p).split(' ').length, p.cut ? 5 : 4, `${p.id} corners`)
  }
  assert.deepEqual(D.PLOTS.filter((p) => p.cut).map((p) => p.id).sort(), ['P-17', 'P-24', 'P-31', 'P-33'])
  for (const p of D.PLOTS.filter((q) => q.cut)) { const pts = D.plotPoints(p).split(' ').map((s) => s.split(',').map(Number)); for (let i = 0; i < pts.length; i++) { const [a, b] = [pts[i], pts[(i + 1) % pts.length]]; assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 0, `${p.id} has a repeated point`) } }
})

test('selecting a plot changes the total: a corner plot pays the corner charge, a park-side plot the park charge', () => {
  const total = (id) => { const s = D.plotSheet(D.PLOTS.find((p) => p.id === id)); return s.base + s.extras.reduce((a, [, v]) => a + v, 0) }
  const corner = D.plotSheet(D.PLOTS.find((p) => p.id === 'P-17')), plain = D.plotSheet(D.PLOTS.find((p) => p.id === 'P-15'))
  assert.ok(corner.extras.some(([l]) => l === 'Corner PLC')); assert.equal(plain.extras.length, 0)
  assert.ok(D.plotSheet(D.PLOTS.find((p) => p.id === 'P-32')).extras.some(([l]) => l === 'Park-facing PLC'))
  assert.notEqual(total('P-15'), total('P-16'))
})

test('the drawings are keyboard-operable buttons, labelled, show status in text and carry the sample note', () => {
  for (const f of ['FloorplateSvg', 'PlotMasterplanSvg']) {
    const src = read(`components/marketing/visual/${f}.tsx`)
    assert.match(src, /role="button"/); assert.match(src, /tabIndex=\{0\}/); assert.match(src, /onKeyDown/); assert.match(src, /aria-pressed/); assert.match(src, /LABEL\[/)
  }
  const fp = read('components/marketing/visual/FloorplateSvg.tsx')
  for (const w of ['Corridor · 6 ft', 'Balcony', 'Lifts', 'Stair']) assert.ok(fp.includes(w), w)
  assert.match(fp, /faces north|N<\/text>/)
  const mp = read('components/marketing/visual/PlotMasterplanSvg.tsx')
  for (const w of ['50 ft main road', '30 ft road', 'Park', 'Sq.Yds']) assert.ok(mp.includes(w), w)
  assert.match(read('components/marketing/motion/InventoryCostBento.tsx'), /Illustration, not to scale/)
})
