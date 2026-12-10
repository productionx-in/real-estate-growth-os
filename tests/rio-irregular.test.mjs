// Rio on plots that are not rectangles: fan-shaped trapezoids, a triangle, a pentagon corner plot, wedges round a curved
// roundabout, and a wobbly hand-drawn sheet with pen gaps. Every picture is drawn here, so the true plot count and each
// plot's true area are known; the traced polygon must keep the real shape (not be squared off to its bounding box).
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const { detectCells } = jiti(path.join(root, 'lib/plots/cells.ts'))

const canvas = (W, H) => ({ data: new Uint8Array(W * H * 3).fill(245), width: W, height: H, channels: 3 })
function dot(r, x, y, v = 20) {
  x = Math.round(x); y = Math.round(y)
  if (x < 0 || y < 0 || x >= r.width || y >= r.height) return
  const i = (y * r.width + x) * 3; r.data[i] = r.data[i + 1] = r.data[i + 2] = v
}
/** A 3px pen line. `wobble` shakes the hand by up to that many pixels; `gaps` lifts the pen near the ends. */
function line(r, a, b, { wobble = 0, rnd = Math.random, ink = 20 } = {}) {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))
  let ox = 0, oy = 0
  for (let i = 0; i <= n; i++) {
    const t = i / n
    if (wobble && i % 9 === 0) { ox = (rnd() - 0.5) * 2 * wobble; oy = (rnd() - 0.5) * 2 * wobble }
    const x = a[0] + (b[0] - a[0]) * t + ox, y = a[1] + (b[1] - a[1]) * t + oy
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) dot(r, x + dx, y + dy, ink)
  }
}
const poly = (r, pts, o) => pts.forEach((p, i) => line(r, p, pts[(i + 1) % pts.length], o))
const arc = (cx, cy, rad, a0, a1, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * (i / n); return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)] })
const shoelace = (pts) => Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0)) / 2
/** The polygon the app would store, back in pixels. */
const px = (cell, W, H) => cell.points.map(([x, y]) => [x * W, y * H])
/** The real plot a traced cell belongs to: the one whose centre it contains. */
const nearest = (truth, cell, W, H) => truth.reduce((b, t) => (Math.hypot(t.c[0] - cell.centre[0] * W, t.c[1] - cell.centre[1] * H) < Math.hypot(b.c[0] - cell.centre[0] * W, b.c[1] - cell.centre[1] * H) ? t : b))
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length

function check(res, truth, W, H, { tol = 0.12 } = {}) {
  assert.equal(res.plots.length, truth.length, `found ${res.plots.length} of ${truth.length}`)
  for (const cell of res.plots) {
    const t = nearest(truth, cell, W, H)
    const got = shoelace(px(cell, W, H)), want = t.area
    assert.ok(Math.abs(got - want) / want < tol, `${t.name}: traced area ${Math.round(got)} vs real ${Math.round(want)}`)
  }
}

test('a fan of trapezoids (a road bending round a block) keeps its angled sides', () => {
  const W = 900, H = 700, r = canvas(W, H), truth = []
  // Five trapezoids between a short top edge and a long bottom edge.
  for (let i = 0; i < 5; i++) {
    const top = [200 + i * 60, 100], top2 = [260 + i * 60, 100], bot = [100 + i * 140, 420], bot2 = [240 + i * 140, 420]
    const p = [top, top2, bot2, bot]
    poly(r, p); truth.push({ name: `trap${i}`, area: shoelace(p), c: [(top[0] + top2[0] + bot[0] + bot2[0]) / 4, (top[1] + top2[1] + bot[1] + bot2[1]) / 4] })
  }
  const res = detectCells(r, { pad: 8 })
  check(res, truth, W, H)
  const slanted = res.plots.filter((c) => { const p = px(c, W, H); const xs = p.map((q) => q[0]); const bb = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...p.map((q) => q[1])) - Math.min(...p.map((q) => q[1]))); return shoelace(p) < bb * 0.85 })
  assert.ok(slanted.length >= 4, 'the slanted plots are polygons, not their bounding boxes')
})

test('a triangle and a pentagon corner plot come out with the right number of corners', () => {
  const W = 800, H = 600, r = canvas(W, H)
  const tri = [[100, 100], [380, 100], [100, 420]], pent = [[450, 120], [700, 120], [740, 300], [600, 440], [450, 340]]
  poly(r, tri); poly(r, pent)
  const truth = [{ name: 'tri', area: shoelace(tri), c: [193, 207] }, { name: 'pent', area: shoelace(pent), c: [590, 264] }]
  const res = detectCells(r, { pad: 8 })
  check(res, truth, W, H, { tol: 0.1 }) // the traced inside of a 3px pen line is a little smaller than the centre-line area
  const corners = (n) => px(res.plots.find((c) => Math.hypot(c.centre[0] * W - truth[n].c[0], c.centre[1] * H - truth[n].c[1]) < 80), W, H).length
  assert.equal(corners(0), 3)
  assert.equal(corners(1), 5)
})

test('wedges round a curved roundabout keep their curved edges (more than four corners, area within tolerance)', () => {
  const W = 900, H = 900, r = canvas(W, H), cx = 450, cy = 450, truth = [], n = 8
  const r0 = 120, r1 = 300
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2 + 0.05, a1 = ((i + 1) / n) * Math.PI * 2 - 0.05
    const p = [...arc(cx, cy, r1, a0, a1), ...arc(cx, cy, r0, a1, a0)]
    poly(r, p)
    const m = (a0 + a1) / 2
    truth.push({ name: `wedge${i}`, area: shoelace(p), c: [cx + ((r0 + r1) / 2) * Math.cos(m), cy + ((r0 + r1) / 2) * Math.sin(m)] })
  }
  poly(r, arc(cx, cy, 90, 0, Math.PI * 2, 48)) // the green roundabout in the middle (just an enclosed cell here)
  const res = detectCells(r, { pad: 8 })
  const wedges = { ...res, plots: res.plots.filter((c) => Math.hypot(c.centre[0] * W - cx, c.centre[1] * H - cy) > 100) }
  check(wedges, truth, W, H, { tol: 0.1 })
  assert.ok(wedges.plots.every((c) => c.points.length > 4), 'curved edges are kept as several corners')
  assert.ok(wedges.plots.every((c) => c.points.length <= 24), 'and only a handful, not dozens')
})

test('a wobbly hand-drawn sheet with pen gaps: every plot is still found, with its true area', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const W = 960, H = 720, r = canvas(W, H), truth = []
  const cols = 5, rows = 3, cw = 150, ch = 180, x0 = 80, y0 = 80
  // Quadrilaterals whose corners are nudged by hand, joined with shaky lines that stop a few pixels short of the corner.
  const node = (c, k) => [x0 + c * cw + (rnd() - 0.5) * 14, y0 + k * ch + (rnd() - 0.5) * 14]
  const nodes = Array.from({ length: cols + 1 }, (_, c) => Array.from({ length: rows + 1 }, (_, k) => node(c, k)))
  const seg = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; line(r, [a[0] + u[0] * 2, a[1] + u[1] * 2], [b[0] - u[0] * 2, b[1] - u[1] * 2], { wobble: 1.2, rnd }) }
  for (let c = 0; c <= cols; c++) for (let k = 0; k <= rows; k++) { if (c < cols) seg(nodes[c][k], nodes[c + 1][k]); if (k < rows) seg(nodes[c][k], nodes[c][k + 1]) }
  for (let c = 0; c < cols; c++) for (let k = 0; k < rows; k++) {
    const p = [nodes[c][k], nodes[c + 1][k], nodes[c + 1][k + 1], nodes[c][k + 1]]
    truth.push({ name: `p${c}-${k}`, area: shoelace(p), c: [mean(p.map((q) => q[0])), mean(p.map((q) => q[1]))] })
  }
  const res = detectCells(r, { pad: 8 })
  check(res, truth, W, H, { tol: 0.15 })
})
