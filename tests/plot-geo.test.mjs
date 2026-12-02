// tests/plot-geo.test.mjs — pinning a plot layout to satellite imagery (lib/plots/geo.ts, 20260118).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const G = await jiti.import(path.join(root, 'lib/plots/geo.ts'))
let passed = 0
const test = (n, fn) => { fn(); passed++; console.log(`  ✓ ${n}`) }

test('corners: valid lat/lng only; three points on one line are refused; rounded to 7 places', () => {
  assert.equal(G.cleanCorners(null), null)
  assert.equal(G.cleanCorners({ tl: [91, 0], tr: [0, 1], bl: [1, 0] }), null)
  assert.equal(G.cleanCorners({ tl: [1, 1], tr: [1, 1], bl: [1, 1] }), null)
  assert.equal(G.cleanCorners({ tl: [0, 0], tr: [0, 1], bl: [0, 2] }), null, 'collinear')
  assert.deepEqual(G.cleanCorners({ tl: [17.123456789, 78.1], tr: [17.12, 78.2], bl: [17.0, 78.1] }).tl, [17.1234568, 78.1])
})
test('default placement keeps the drawing’s aspect ratio, north up, centred on the site', () => {
  const c = G.defaultCorners([17.4, 78.3], '0 0 1000 500', 300)
  assert.equal(c.tl[0], c.tr[0]); assert.equal(c.tl[1], c.bl[1])
  const hM = (c.tl[0] - c.bl[0]) * 111320, wM = (c.tr[1] - c.tl[1]) * 111320 * Math.cos(17.4 * Math.PI / 180)
  assert.ok(Math.abs(wM - 300) < 0.5 && Math.abs(hM - 150) < 0.5)
})
test('affine maps the drawing’s corners exactly onto the pinned screen points (rotation and skew included)', () => {
  const m = G.affineFor('0 0 200 100', { tl: { x: 10, y: 20 }, tr: { x: 110, y: 70 }, bl: { x: -40, y: 120 } })
  const at = (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]
  assert.deepEqual(at(0, 0), [10, 20]); assert.deepEqual(at(200, 0), [110, 70]); assert.deepEqual(at(0, 100), [-40, 120])
})
test('wired: column checked in the database, managers set it via the layout API, buyers see it only when pinned', () => {
  assert.match(read('supabase/migrations/20260118_plot_map_geo.sql'), /geo_corners \?& ARRAY\['tl', 'tr', 'bl'\]/)
  assert.match(read('lib/dal/plot-layouts.ts'), /Those corners cannot place the map/)
  assert.match(read('app/m/[token]/page.tsx'), /map\.geoCorners && !embed && <PublicSatellite/)
})
console.log(`plot-geo: ${passed} passed`)
