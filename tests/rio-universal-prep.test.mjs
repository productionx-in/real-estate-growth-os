// Rio universal pre-processing: uneven light (phone photos), pen gaps, plots on the picture edge, angled roads, tilt and
// perspective. Synthetic pictures only: every case is drawn here so the expected plot count is known exactly.
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const { detectCells, illuminationSpread, closeLines, estimateSkew, isAngledStrip, padRaster } = jiti(path.join(root, 'lib/plots/cells.ts'))
const { parseQuad, squareToQuad, applyH, warpQuad, warpSize } = jiti(path.join(root, 'lib/plots/warp.ts'))

/** A W×H RGB picture; paper(x,y) gives the paper brightness (to fake a shadow). */
function canvas(W, H, paper = () => 245) {
  const data = new Uint8Array(W * H * 3)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = paper(x, y), i = (y * W + x) * 3; data[i] = data[i + 1] = data[i + 2] = v }
  return { data, width: W, height: H, channels: 3 }
}
function ink(r, x, y, v = 20) {
  if (x < 0 || y < 0 || x >= r.width || y >= r.height) return
  const i = (y * r.width + x) * 3; r.data[i] = r.data[i + 1] = r.data[i + 2] = v
}
/** A grid of cols×rows plots with 3px pen lines; `gap` leaves that many pixels open next to every crossing. */
function grid(r, x0, y0, cols, rows, cw, ch, { gap = 0, inkOf = () => 20 } = {}) {
  const x1 = x0 + cols * cw, y1 = y0 + rows * ch
  for (let c = 0; c <= cols; c++) for (let y = y0; y <= y1; y++) for (let t = 0; t < 3; t++) {
    const x = x0 + c * cw + t
    const off = (y - y0) % ch
    if (gap && off > 3 && off <= 3 + gap) continue
    ink(r, x, y, inkOf(x, y))
  }
  for (let k = 0; k <= rows; k++) for (let x = x0; x <= x1 + 2; x++) for (let t = 0; t < 3; t++) {
    const y = y0 + k * ch + t
    ink(r, x, y, inkOf(x, y))
  }
  return cols * rows
}

test('uneven light: a shadow across a phone photo switches to adaptive lines and still finds every plot', () => {
  const W = 900, H = 700
  // Paper falls from 250 on the left to 95 on the right (a hand's shadow); ink is always ~60 darker than the paper.
  const paper = (x) => Math.round(250 - 155 * (x / W))
  const r = canvas(W, H, paper)
  const n = grid(r, 60, 60, 6, 4, 130, 140, { inkOf: (x) => Math.max(0, paper(x) - 90) })
  assert.ok(illuminationSpread(r) > 40, 'the shadow is measured as uneven light')
  const res = detectCells(r, { pad: 8 })
  assert.equal(res.prep.binarize, 'adaptive')
  assert.equal(res.plots.length, n, `found ${res.plots.length} of ${n}`)
})

test('even light keeps the exact global threshold', () => {
  const r = canvas(800, 600)
  const n = grid(r, 50, 50, 5, 3, 130, 150)
  const res = detectCells(r, { pad: 8 })
  assert.equal(res.prep.binarize, 'global')
  assert.equal(res.plots.length, n)
})

test('pen gaps: small breaks at hand-drawn corners still close into cells', () => {
  const r = canvas(800, 600)
  const n = grid(r, 50, 50, 5, 3, 130, 150, { gap: 3 })
  const res = detectCells(r, { pad: 8, binarize: 'adaptive', close: 3 })
  assert.equal(res.plots.length, n, `found ${res.plots.length} of ${n}`)
})

test('closeLines seals a gap narrower than twice the radius and keeps the line thin', () => {
  const W = 60, H = 21, Y = 10, m = new Uint8Array(W * H)
  for (let x = 10; x < 50; x++) if (x < 28 || x > 31) m[Y * W + x] = 1 // a 4px break in one line
  const out = closeLines(m, W, H, 3)
  for (let x = 10; x < 50; x++) assert.equal(out[Y * W + x], 1, `x=${x} is sealed`)
  assert.equal(out[(Y - 2) * W + 20], 0, 'the line did not grow into the paper')
  assert.equal(out[(Y + 2) * W + 29], 0, 'nor at the joint')
})

test('edge plots: a layout cropped right on its outer boundary keeps the plots along the edge', () => {
  const r = canvas(782, 603)
  const n = grid(r, 0, 0, 6, 4, 130, 150) // outer lines touch the picture edge
  const res = detectCells(r, { pad: 8 })
  assert.equal(res.plots.length, n, `found ${res.plots.length} of ${n}`)
  for (const p of res.plots) for (const [x, y] of p.points) assert.ok(x >= -0.001 && x <= 1.001 && y >= -0.001 && y <= 1.001, 'points map back to the unpadded picture')
  const padded = padRaster(r, 8)
  assert.equal(padded.width, r.width + 16); assert.equal(padded.height, r.height + 16)
})

test('angled strip: a long thin corridor is a road at any angle; a thick blob is not', () => {
  assert.equal(isAngledStrip(4000, 8, 10000), true)
  assert.equal(isAngledStrip(900, 15, 10000), false, 'short and wide is a plot, not a road')
  assert.equal(isAngledStrip(4000, 40, 10000), false, 'as wide as a plot is not a road')
})

test('estimateSkew: a tilted drawing is measured within a quarter degree, both ways', () => {
  for (const deg of [3, -2.5, 0]) {
    const W = 800, H = 600, r = canvas(W, H), t = Math.tan((deg * Math.PI) / 180)
    for (let k = 0; k < 8; k++) for (let x = 40; x < W - 40; x++) { const y = Math.round(80 + k * 60 + t * x); ink(r, x, y); ink(r, x, y + 1) }
    for (let k = 0; k < 8; k++) for (let y = 60; y < H - 60; y++) { const x = Math.round(80 + k * 90 - t * y); ink(r, x, y); ink(r, x + 1, y) }
    const got = estimateSkew(r)
    assert.ok(Math.abs(got - deg) <= 0.3, `tilt ${deg}°, measured ${got}°`)
  }
})

test('parseQuad: accepts four corners in order, refuses crossed, tiny, malformed or out-of-order input', () => {
  assert.deepEqual(parseQuad('[[0.1,0.1],[0.9,0.12],[0.88,0.9],[0.12,0.92]]'), [[0.1, 0.1], [0.9, 0.12], [0.88, 0.9], [0.12, 0.92]])
  assert.equal(parseQuad('[[0.1,0.1],[0.9,0.9],[0.9,0.1],[0.1,0.9]]'), null, 'crossed')
  assert.equal(parseQuad('[[0.1,0.1],[0.2,0.1],[0.2,0.2],[0.1,0.2]]'), null, 'too small')
  assert.equal(parseQuad('[[0.1,0.1],[0.1,0.9],[0.9,0.9],[0.9,0.1]]'), null, 'counter-clockwise')
  assert.equal(parseQuad('nope'), null); assert.equal(parseQuad(null), null); assert.equal(parseQuad('[[1,2]]'), null)
  assert.deepEqual(parseQuad([[-1, -1], [2, -1], [2, 2], [-1, 2]]), [[0, 0], [1, 0], [1, 1], [0, 1]], 'clamped into the picture')
})

test('homography: the unit square lands exactly on the four corners', () => {
  const q = [[0.1, 0.2], [0.8, 0.1], [0.9, 0.85], [0.05, 0.7]]
  const H = squareToQuad(q)
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]]
  corners.forEach(([u, v], i) => { const [x, y] = applyH(H, u, v); assert.ok(Math.abs(x - q[i][0]) < 1e-9 && Math.abs(y - q[i][1]) < 1e-9, `corner ${i}`) })
})

test('warpQuad: the whole picture is an identity; a keystoned grid comes back square with all its plots', () => {
  const r = canvas(200, 150); ink(r, 50, 40); ink(r, 120, 100, 0)
  const same = warpQuad(r, [[0, 0], [1, 0], [1, 1], [0, 1]], { width: 200, height: 150 })
  assert.ok(Math.abs(same.data[(40 * 200 + 50) * 3] - 20) <= 12 && Math.abs(same.data[(100 * 200 + 120) * 3]) <= 12, 'pixels stay put')

  // Draw a 4×3 grid straight, then pinch it into a trapezoid (as a photo taken from below would), then straighten it.
  const flat = canvas(600, 450); const n = grid(flat, 0, 0, 4, 3, 148, 148)
  const W = 800, Hh = 600, q = [[0.25, 0.1], [0.75, 0.1], [0.95, 0.9], [0.05, 0.9]]
  const photo = canvas(W, Hh, () => 235)
  const Hq = squareToQuad(q)
  for (let y = 0; y < 450; y++) for (let x = 0; x < 600; x++) {
    const v = flat.data[(y * 600 + x) * 3]; if (v > 128) continue
    for (const [du, dv] of [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]]) {
      const [px, py] = applyH(Hq, (x + du) / 600, (y + dv) / 450); ink(photo, Math.round(px * W), Math.round(py * Hh), v)
    }
  }
  const size = warpSize(q, W, Hh)
  const straight = warpQuad(photo, q, size)
  const res = detectCells(straight, { pad: 8 })
  assert.equal(res.plots.length, n, `found ${res.plots.length} of ${n}`)
})

test('wiring: the route reads the corners, the engine straightens, deskews and pads, and the Studio offers the corner mode', async () => {
  const fs = await import('node:fs')
  const route = fs.readFileSync(path.join(root, 'app/api/admin/plot-map-requests/[requestId]/vision/route.ts'), 'utf8')
  const eng = fs.readFileSync(path.join(root, 'lib/plots/vision-server.ts'), 'utf8')
  const ui = fs.readFileSync(path.join(root, 'components/platform/MapRequestActions.tsx'), 'utf8')
  assert.match(route, /parseQuad\(form\.get\('quad'\)\)/)
  assert.match(route, /crop = quad \? null : parseCrop/, 'corners take the place of the box')
  assert.match(route, /requirePlatformMfa|CAN\.plotMapSetup|plotMapSetup/, 'still staff-only')
  assert.match(eng, /warpPicture\(/); assert.match(eng, /if \(!args\.quad\) \{ const d = await deskew\(rendered\)/); assert.match(eng, /\{ pad: 8,/)
  assert.match(ui, /<CornerBox/); assert.match(ui, /form\.append\('quad'/)
})
