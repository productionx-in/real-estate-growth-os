// Rio Vision Extract: plot outlines come from the picture's own drawn lines (deterministic cells, so no drift and no
// overlap); the AI only READS numbers on overlapping tiles; the Gemini call is exact and key-safe; the crop box, the
// route, the button and the Studio nudge are wired the way the rules require (staff only, a draft only, off without a key).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createJiti } from 'jiti'
const jiti = createJiti(import.meta.url, { alias: { '@': new URL('..', import.meta.url).pathname.replace(/\/$/, '') } })
const v = jiti('../lib/plots/vision.ts')
const c = jiti('../lib/plots/cells.ts')
const g = jiti('../lib/plots/geometry.ts')
const nudge = jiti('../lib/plots/nudge.ts')
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
let n = 0
const test = async (name, fn) => { await fn(); n++ }

/** A white RGB page with a ruled grid (cols × rows of cells, 4 px lines), optional green cells, and a title block. */
function layout({ W = 700, H = 450, cols = 6, rows = 3, x0 = 20, y0 = 20, cw = 100, ch = 120, green = [] } = {}) {
  const data = new Uint8Array(W * H * 3).fill(255)
  const rect = (x, y, w, h, rgb) => { for (let j = y; j < y + h && j < H; j++) for (let i = x; i < x + w && i < W; i++) { const p = (j * W + i) * 3; data[p] = rgb[0]; data[p + 1] = rgb[1]; data[p + 2] = rgb[2] } }
  for (const [col, row] of green) rect(x0 + col * cw + 4, y0 + row * ch + 4, cw - 4, ch - 4, [70, 160, 70])
  for (let i = 0; i <= cols; i++) rect(x0 + i * cw, y0, 4, rows * ch + 4, [20, 20, 20])
  for (let j = 0; j <= rows; j++) rect(x0, y0 + j * ch, cols * cw + 4, 4, [20, 20, 20])
  return { data, width: W, height: H, channels: 3 }
}
const cellOf = (col, row, o = {}) => { const { W = 700, H = 450, x0 = 20, y0 = 20, cw = 100, ch = 120 } = o; return { x: (x0 + col * cw + 4) / W, y: (y0 + row * ch + 4) / H, w: (cw - 4) / W, h: (ch - 4) / H } }

await test('it is off until a key AND a model are named; no model is assumed', () => {
  assert.equal(v.visionConfig({}), null)
  assert.equal(v.visionConfig({ GEMINI_API_KEY: 'k' }), null)
  assert.equal(v.visionConfig({ REGROW_MODEL_GEMINI: 'm' }), null)
  assert.equal(v.visionConfig({ GEMINI_API_KEY: ' k ', REGROW_MODEL_GEMINI: 'base', REGROW_MODEL_GEMINI_VISION: 'vis' }).model, 'vis')
  assert.equal(v.visionConfig({ GEMINI_API_KEY: 'k', REGROW_MODEL_GEMINI: 'base' }).model, 'base')
})

await test('cells: every drawn cell is found exactly, green parks and the outside are set aside, nothing overlaps', () => {
  const r = c.detectCells(layout({ green: [[2, 1]] }))
  assert.equal(r.counts.plot, 17); assert.equal(r.counts.park, 1); assert.ok(r.counts.outside >= 1)
  for (const p of r.plots) {
    assert.equal(p.points.length, 4, 'a drawn rectangle comes back with its four corners')
    const col = Math.round((p.centre[0] * 700 - 74) / 100), row = Math.round((p.centre[1] * 450 - 80) / 120)
    const want = cellOf(col, row)
    const xs = p.points.map((q) => q[0]), ys = p.points.map((q) => q[1])
    assert.ok(Math.abs(Math.min(...xs) - want.x) < 3 / 700 && Math.abs(Math.max(...xs) - (want.x + want.w)) < 3 / 700, `x edges of ${col},${row}`)
    assert.ok(Math.abs(Math.min(...ys) - want.y) < 3 / 450 && Math.abs(Math.max(...ys) - (want.y + want.h)) < 3 / 450, `y edges of ${col},${row}`)
  }
  for (let i = 0; i < r.plots.length; i++) for (let j = i + 1; j < r.plots.length; j++) assert.equal(g.overlaps(r.plots[i].points, r.plots[j].points), false, 'zero overlap by construction')
})
await test('cells: an oversize area (a big open block) and a thin road are not plots', () => {
  const l = layout({ cols: 6, rows: 3 })
  // wipe the lines inside five columns × three rows: one big block (15× a plot)
  const { data, width: W } = l
  for (let j = 24; j < 380; j++) for (let i = 25; i < 520; i++) { const p = (j * W + i) * 3; data[p] = data[p + 1] = data[p + 2] = 255 }
  const r = c.detectCells(l)
  assert.ok(r.counts.oversize >= 1, 'the merged block is set aside')
  assert.ok(r.plots.every((p) => p.area < r.medianArea * 3), 'no plot is much bigger than the typical one')
})
await test('crop: the block of plots is found without the title block, and re-cropped cells sit exactly in the crop', () => {
  const r = c.detectCells(layout({ W: 700, H: 600 }))
  const box = c.plotBlockBox(r.plots)
  assert.ok(box && box.y + box.h < 0.7, 'the empty bottom (title block) is outside the box')
  const cropped = c.recropCells(r.plots, box)
  assert.equal(cropped.length, r.plots.length)
  for (const p of cropped) for (const [x, y] of p.points) assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1)
  const a = r.plots[0].points[0], b = cropped[0].points[0]
  assert.ok(Math.abs((b[0] * box.w + box.x) - a[0]) < 2e-6 && Math.abs((b[1] * box.h + box.y) - a[1]) < 2e-6, 'the same pixel, in the crop’s space')
  assert.equal(c.plotBlockBox([{ bbox: [0, 0, 1, 1], area: 1 }]), null, 'a box that is the whole page is no crop')
})

await test('tiles: overlap, cover the whole picture, and finer for bigger layouts', () => {
  assert.equal(v.tilesFor(10), 1); assert.equal(v.tilesFor(60), 2); assert.equal(v.tilesFor(220), 3)
  for (const k of [1, 2, 3]) {
    const t = v.tileGrid(k)
    assert.equal(t.length, k * k)
    const maxX = Math.max(...t.map((q) => q.x + q.w)), maxY = Math.max(...t.map((q) => q.y + q.h))
    assert.ok(Math.abs(maxX - 1) < 1e-5 && Math.abs(maxY - 1) < 1e-5, 'the last tile ends at the picture edge')
    assert.ok(t.every((q) => q.x >= 0 && q.y >= 0))
    if (k > 1) assert.ok(t[0].x + t[0].w > t[1].x, 'neighbouring tiles overlap')
  }
})
await test('a tile answer (Gemini box_2d, [ymin, xmin, ymax, xmax]) maps to the whole picture; bad answers are refused', () => {
  const tile = { x: 0.5, y: 0.25, w: 0.5, h: 0.5 }
  const a = v.parseTileAnswer(JSON.stringify({ labels: [{ text: ' 12 ', box_2d: [480, 480, 520, 520] }, { text: 'Road 40 ft', box_2d: [0, 0, 20, 20] }, { text: '7', box_2d: [0, 0, 5000, 20] }, { text: 'N-46', box_2d: [1000, 0, 1000, 0] }, { text: '8', x: 500, y: 500 }], skips: [{ kind: 'park', box_2d: [100, 100, 100, 100] }] }), tile)
  assert.deepEqual(a.labels.map((l) => l.text), ['12', 'N-46', '8'], 'road widths and out-of-range boxes are dropped; the older x,y form still reads')
  const m = v.mapRead(a)
  assert.deepEqual(m.labels[0].at, [0.75, 0.5]); assert.deepEqual(m.skips[0].at, [0.55, 0.3])
  assert.deepEqual(v.mapRead(a, true).labels[0].at, [0.75, 0.5], 'a square pair is the same either way')
  assert.equal(v.parseTileAnswer('not json', tile), null); assert.equal(v.parseTileAnswer('{"labels":"x"}', tile), null)
})
await test('the reading order is checked against the real cells: a model that swaps (y, x) is detected, never silently misplaced', () => {
  const o = { W: 900, H: 250, cols: 8, rows: 1 }
  const r = c.detectCells(layout(o))
  const cells = [[5, 0, '6'], [6, 0, '7'], [7, 0, '8'], [4, 0, '5'], [6, 0, '9']]
  const mk = (swap) => ({ tile: { x: 0, y: 0, w: 1, h: 1 }, labels: cells.map(([col, row, t]) => { const b = cellOf(col, row, o); const x = b.x + b.w / 2, y = b.y + b.h / 2; return { text: t, at: swap ? [y, x] : [x, y] } }), skips: [] })
  assert.equal(v.chooseOrder(r, [mk(false)]).swap, false)
  const sw = v.chooseOrder(r, [mk(true)])
  assert.equal(sw.swap, true); assert.ok(sw.rate > 0.5)
  const none = v.chooseOrder(r, [{ tile: { x: 0, y: 0, w: 1, h: 1 }, labels: [{ text: '1', at: [0.99, 0.99] }], skips: [] }])
  assert.equal(none.rate, 0, 'numbers that land nowhere give a zero rate, which the run refuses')
})
await test('pre-pass: border colour, non-plot fills and numbering style are read defensively and shape the tile prompt', () => {
  const p = v.parsePreAnswer(JSON.stringify({ border_color: '#CC2222', non_plot: [{ kind: 'park', color: '#66AA66' }, { kind: 'plot fill', color: '#EEDDAA' }, { kind: 'road', color: '#FFFFFF' }, { kind: 'x', color: 'nope' }], numbering: 'alphanumeric', examples: ['A-12', 'Road 40', 'N-46'], notes: 'illustrated brochure' }))
  assert.deepEqual(p.borderRgb, [204, 34, 34]); assert.deepEqual(p.nonPlot.map((n) => n.kind), ['park'], 'white, the plot fill itself and bad colours never become non-plot masks')
  assert.equal(p.numbering, 'alphanumeric'); assert.deepEqual(p.examples, ['A-12', 'N-46'])
  assert.equal(v.parsePreAnswer(JSON.stringify({ border_color: '#101010', non_plot: [], numbering: 'numeric', examples: [] })).borderRgb, null, 'plain black linework needs no special colour')
  assert.equal(v.parsePreAnswer('nope'), null)
  assert.match(v.tilePrompt(p), /A-12, N-46/); assert.match(v.tilePrompt(null), /box_2d/)
})
await test('coloured brochure layouts: red borders and a painted park are handled from the pre-pass, not hard-coded colours', () => {
  const l = layout({ green: [[2, 1]] })
  // repaint the black lines red and the green park a tan that is NOT green
  for (let i = 0; i < l.data.length; i += 3) {
    if (l.data[i] === 20) { l.data[i] = 200; l.data[i + 1] = 30; l.data[i + 2] = 30 } else if (l.data[i] === 70 && l.data[i + 1] === 160) { l.data[i] = 200; l.data[i + 1] = 170; l.data[i + 2] = 110 }
  }
  const blind = c.detectCells(l)
  assert.ok(blind.counts.plot < 5, 'default dark-line detection cannot read red borders')
  const style = v.parsePreAnswer(JSON.stringify({ border_color: '#C81E1E', non_plot: [{ kind: 'park', color: '#C8AA6E' }], numbering: 'numeric', examples: ['1'] }))
  const r = c.detectCells(l, { lineRgb: style.borderRgb, nonPlot: style.nonPlot })
  assert.equal(r.counts.plot, 17); assert.equal(r.counts.park, 1)
})
await test('cells: specks from big printed digits do not shrink the "typical plot" and turn real plots into oversize blocks', () => {
  const l = layout()
  // 54 closed boxes (like the counters inside big printed digits): 9 inside each plot of the first row, far smaller than a plot
  const { data, width: W } = l
  const box = (x, y) => { for (let j = 0; j < 28; j++) for (let i = 0; i < 28; i++) { if (i < 4 || j < 4 || i > 23 || j > 23) { const p = ((y + j) * W + x + i) * 3; data[p] = data[p + 1] = data[p + 2] = 20 } } }
  for (let k = 0; k < 6; k++) for (let m = 0; m < 9; m++) box(30 + k * 100 + (m % 3) * 30, 28 + Math.floor(m / 3) * 30)
  const r = c.detectCells(l)
  assert.equal(r.counts.plot, 18, 'all real plots survive; the specks are set aside')
})

await test('numbers land on the cell they sit in; unread cells are flagged, never guessed; AI skips only drop empty cells', () => {
  const r = c.detectCells(layout({ green: [[2, 1]] }))
  const at = (col, row) => { const b = cellOf(col, row); return [b.x + b.w / 2, b.y + b.h / 2] }
  const reads = [
    { labels: [{ text: '1', at: at(0, 0) }, { text: '2', at: at(1, 0) }, { text: '2', at: at(1, 0) }, { text: '3', at: at(2, 0) }, { text: '9', at: [0.99, 0.99] }, { text: '5', at: at(4, 1) }, { text: '6', at: at(5, 1) }], skips: [{ kind: 'park', at: at(3, 1) }, { kind: 'legend', at: at(5, 1) }] },
    { labels: [{ text: '3', at: at(2, 0) }, { text: '4', at: at(3, 0) }, { text: '3', at: at(5, 2) }], skips: [] },
  ]
  const { shapes, report } = v.assignLabels(r, reads, { n: 2, failed: 0 })
  const byLabel = Object.fromEntries(shapes.map((s) => [s.label, s]))
  assert.ok(byLabel['1'] && byLabel['2'] && byLabel['4'] && byLabel['5'] && byLabel['6'], 'a number placed in a cell labels that cell')
  assert.ok(byLabel['6'], 'an AI skip does not drop a cell where a number was read')
  assert.equal(report.skippedByAi, 1, 'the empty cell the AI marked as non-plot is dropped')
  assert.ok(report.duplicates.includes('3') && byLabel['3 (2)'], 'a number used twice is kept and flagged')
  assert.ok(report.unnumbered.length >= 1 && report.unnumbered.every((u) => /^Unnumbered /.test(u)), 'cells with no number read are flagged, not invented')
  assert.equal(report.overlaps.length, 0); assert.equal(report.tiles.n, 2)
  assert.equal(report.unplaced, 1, 'a number far from any plot is reported, not forced')
  assert.ok(shapes.every((s) => g.shapeProblem({ label: s.label, kind: 'polygon', points: s.points, unitId: null }) === null))
  const best = v.assignLabels(r, [{ labels: [{ text: '8', at: at(0, 0) }], skips: [] }, { labels: [{ text: '8', at: at(0, 0) }, { text: '9', at: at(0, 0) }], skips: [] }], { n: 2, failed: 0 })
  assert.ok(best.shapes.some((s) => s.label === '8') && best.report.conflicts.length === 1, 'the most-agreed number wins and the conflict is listed')
})

await test('studio nudge: moves and scales the whole block about its centre, clamps to the page, never mutates', () => {
  const shapes = [{ label: 'a', points: [[0.2, 0.2], [0.4, 0.2], [0.4, 0.4], [0.2, 0.4]] }, { label: 'b', points: [[0.6, 0.6], [0.8, 0.6], [0.8, 0.8], [0.6, 0.8]] }]
  const keep = JSON.stringify(shapes)
  const moved = nudge.nudgeShapes(shapes, { dx: 0.01, dy: -0.02 })
  assert.deepEqual(moved[0].points[0], [0.21, 0.18]); assert.equal(JSON.stringify(shapes), keep)
  const scaled = nudge.nudgeShapes(shapes, { sx: 1.1, sy: 0.9 })
  assert.deepEqual(nudge.blockCentre(scaled).map((x) => Math.round(x * 1e6) / 1e6), [0.5, 0.5], 'the centre stays put')
  assert.ok(Math.abs((scaled[1].points[1][0] - scaled[0].points[0][0]) - 0.6 * 1.1) < 1e-5)
  const edge = nudge.nudgeShapes(shapes, { dx: 0.5 })
  assert.ok(edge.every((s) => s.points.every(([x, y]) => x <= 1 && y >= 0)))
  assert.equal(nudge.nudgeShapes(shapes, {}), shapes, 'no change returns the same list')
  assert.deepEqual(nudge.cleanNudge({ sx: 99, dx: Number.NaN }), { dx: 0, dy: 0, sx: 2, sy: 1 })
  assert.equal(nudge.nudgeShapes([], { dx: 0.1 }).length, 0)
})

const server = read('lib/plots/vision-server.ts')
await test('the Gemini call sends one tile and the tile prompt, never leaks the key into errors, and handles refusals', async () => {
  const { askGemini } = jiti('../lib/plots/vision-server.ts')
  let seen
  const ok = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"labels":[],"skips":[]}' }] }, finishReason: 'STOP' }] }), { status: 200 }) }
  const a = await askGemini({ key: 'SECRET-KEY', model: 'm-1' }, new Uint8Array([1, 2, 3]), ok)
  assert.equal(a.text, '{"labels":[],"skips":[]}')
  assert.match(seen.url, /models\/m-1:generateContent$/); assert.doesNotMatch(seen.url, /SECRET-KEY/, 'key is a header, not in the URL')
  assert.equal(seen.init.headers['x-goog-api-key'], 'SECRET-KEY')
  const body = JSON.parse(seen.init.body)
  assert.equal(body.contents[0].parts[0].inline_data.mime_type, 'image/jpeg'); assert.equal(body.generationConfig.temperature, 0)
  assert.match(body.contents[0].parts[1].text, /PLOT NUMBER/); assert.doesNotMatch(body.contents[0].parts[1].text, /outline|polygon|corner/i, 'the AI is never asked for shapes')
  const safety = async () => new Response(JSON.stringify({ candidates: [{ finishReason: 'SAFETY' }] }), { status: 200 })
  assert.equal((await askGemini({ key: 'K', model: 'm' }, new Uint8Array(1), safety)).refused, true)
  const bad = async () => new Response('SECRET-KEY denied', { status: 403 })
  await assert.rejects(() => askGemini({ key: 'SECRET-KEY', model: 'm' }, new Uint8Array(1), bad), (e) => !/SECRET-KEY/.test(e.message))
  assert.doesNotMatch(server, /console\.(log|error)|process\.env\.GEMINI_API_KEY/, 'the key is read only through visionConfig')
})
await test('without a key the run answers 503 before touching the database', async () => {
  const { runVisionExtract } = jiti('../lib/plots/vision-server.ts')
  const r = await runVisionExtract({ from() { throw new Error('db touched') } }, { id: 'x', staffUserId: 'y', env: {} })
  assert.equal(r.ok, false); assert.equal(r.status, 503); assert.match(r.error, /GEMINI_API_KEY/)
})
await test('the crop box is parsed defensively', () => {
  const { parseCrop } = jiti('../lib/plots/vision-server.ts')
  assert.equal(parseCrop(null), null); assert.equal(parseCrop('x'), null); assert.equal(parseCrop('{"x":0,"y":0,"w":0.02,"h":0.5}'), null, 'too small')
  assert.deepEqual(parseCrop('{"x":0.1,"y":0.1,"w":0.5,"h":0.5}'), { x: 0.1, y: 0.1, w: 0.5, h: 0.5 })
  assert.deepEqual(parseCrop('{"x":0.8,"y":0,"w":0.9,"h":1}'), { x: 0.8, y: 0, w: 0.2, h: 1 }, 'clamped to the page')
  assert.equal(parseCrop('{"x":"a","y":0,"w":1,"h":1}'), null)
})
await test('pipeline: crop → cells → auto-crop → tiles → numbers; a failed run never falls back to AI-drawn shapes', () => {
  const code = server.replace(/\/\/.*$/gm, '')
  for (const part of ['detectCells', 'plotBlockBox', 'recropCells', 'tileGrid', 'assignLabels', 'persistDraft']) assert.match(code, new RegExp(part))
  assert.match(code, /chooseOrder\(found, reads\)/); assert.match(code, /order\.rate < 0\.25/); assert.match(code, /readStyle/); assert.match(code, /found\.plots\.length < 5/); assert.match(code, /failed > tiles\.length \/ 2/)
  assert.doesNotMatch(code, /visionShapes|parseVisionAnswer/)
})
await test('route: staff with MFA, rate-limited, logged, takes the crop, and saves a draft only (no approve/publish/link)', () => {
  const route = read('app/api/admin/plot-map-requests/[requestId]/vision/route.ts')
  assert.match(route, /authenticatePlatformAdmin\(\[\.\.\.CAN\.plotMapSetup\], true\)/); assert.match(route, /parseCrop\(form\.get\('crop'\)\)/)
  assert.match(route, /checkDistributedRateLimit/); assert.match(route, /logPlatformAction/); assert.match(route, /request_vision_run/)
  const code = (route + server).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.doesNotMatch(code, /go_live|goLive|publish|approve|plot_map_unit_links|unit_id/i, 'no approve/publish/link in code')
  assert.match(read('lib/plots/map-requests.ts'), /export async function persistDraft/)
})
await test('the button: crop box drawn on the plan, PDF crop rendered in the browser; off without a key', () => {
  const ui = read('components/platform/MapRequestActions.tsx')
  assert.match(ui, /Run Rio Vision Extract \(AI\)/); assert.match(ui, /renderPageJpeg\(doc, visionPage, crop\)/); assert.match(ui, /form\.append\('crop'/); assert.match(ui, /<CropBox/)
  assert.match(ui, /disabled=\{!!busy \|\| !visionOn\}/)
  assert.match(ui, /kind === 'png' \|\| kind === 'jpeg' \|\| \(kind === 'pdf' && pageClosed < 3\)/)
  assert.match(read('app/platform/plot-maps/requests/[requestId]/page.tsx'), /visionOn=\{visionConfigured\(\)\}/)
  assert.match(read('components/platform/CropBox.tsx'), /onPointerDown/)
})
await test('Studio: Move and scale all plots is undoable (goes through commit) and uses the pure helper', () => {
  const ed = read('components/plots/ShapeEditor.tsx')
  assert.match(ed, /commit\(nudgeShapes\(shapes, \{ dx: ux \* d, dy: uy \* d \}\)\)/); assert.match(ed, /commit\(nudgeShapes\(shapes, \{ sx, sy \}\)\)/)
  assert.match(ed, /Move and scale all plots/)
  assert.match(ed, /Clean vector map/); assert.match(ed, /clean \? <rect/, 'the toggle swaps the drawing underlay for a blank page')
  assert.match(ed, /drawOnly \|\| !units\.length \? \[\]/, 'unit reconciliation never runs in staff draw-only mode')
})
await test('documented, and Google (Gemini) is disclosed as a sub-processor', () => {
  assert.match(read('docs/operations/ENVIRONMENT.md'), /REGROW_MODEL_GEMINI_VISION/)
  assert.match(read('lib/legal.ts'), /name: 'Google \(Gemini\)'[^}]*active: true/)
})
console.log(`Rio Vision Extract: ${n} checks passed.`)
