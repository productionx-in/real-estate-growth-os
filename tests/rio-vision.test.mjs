// Rio Vision Extract (AI): the answer is never trusted (pure checks), the Gemini call is exact and key-safe, and the
// route, button and docs are wired the way the rules require (staff only, a draft only, off without a key).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createJiti } from 'jiti'
const jiti = createJiti(import.meta.url, { alias: { '@': new URL('..', import.meta.url).pathname.replace(/\/$/, '') } })
const v = jiti('../lib/plots/vision.ts')
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
let n = 0
const test = async (name, fn) => { await fn(); n++ }
const sq = (x, y, s = 40) => [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }]

await test('it is off until a key AND a model are named; no model is assumed', () => {
  assert.equal(v.visionConfig({}), null)
  assert.equal(v.visionConfig({ GEMINI_API_KEY: 'k' }), null)
  assert.equal(v.visionConfig({ REGROW_MODEL_GEMINI: 'm' }), null)
  assert.deepEqual(v.visionConfig({ GEMINI_API_KEY: ' k ', REGROW_MODEL_GEMINI: 'base' }), { key: 'k', model: 'base' })
  assert.equal(v.visionConfig({ GEMINI_API_KEY: 'k', REGROW_MODEL_GEMINI: 'base', REGROW_MODEL_GEMINI_VISION: 'vis' }).model, 'vis')
})
await test('answers that are not the asked-for shape are refused, not guessed at', () => {
  assert.equal(v.parseVisionAnswer('not json'), null)
  assert.equal(v.parseVisionAnswer('{"plots": "x"}'), null)
  assert.equal(v.parseVisionAnswer('{"plots": [{"label":"1","points":[{"x":1,"y":2},{"x":"a","y":3}]}]}')[0].points.length, 1, 'bad corners are dropped')
  assert.equal(v.parseVisionAnswer('{"plots": [{"points":[]}]}').length, 0)
})
await test('corners are scaled to 0–1, clamped to the page and checked like hand-drawn shapes', () => {
  const { shapes, report } = v.visionShapes([
    { label: 'Plot No. 12', points: sq(100, 100) },
    { label: '13', points: [{ x: -50, y: 100 }, { x: 1200, y: 100 }, { x: 1200, y: 140 }, { x: -50, y: 140 }] },
    { label: '14', points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] },
  ])
  assert.equal(shapes[0].label, '12'); assert.deepEqual(shapes[0].points[0], [0.1, 0.1])
  assert.ok(shapes[1].points.every(([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1))
  assert.equal(report.dropped.tooSmall + report.dropped.invalid, 1, 'a two-corner "plot" is dropped')
  assert.equal(report.plots, shapes.length)
})
await test('boundary-sized outlines are dropped; tiny ones too', () => {
  const big = v.visionShapes([{ label: '1', points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }, { x: 0, y: 1000 }] }])
  assert.equal(big.shapes.length, 0); assert.equal(big.report.dropped.tooLarge, 1)
  const tiny = v.visionShapes([{ label: '1', points: sq(10, 10, 0.5) }])
  assert.equal(tiny.shapes.length, 0); assert.equal(tiny.report.dropped.tooSmall, 1)
})
await test('missing numbers become "Unnumbered n" and repeated numbers "12 (2)", both flagged for staff', () => {
  const { shapes, report } = v.visionShapes([
    { label: '12', points: sq(10, 10) }, { label: '12', points: sq(100, 10) }, { label: '', points: sq(200, 10) }, { label: '', points: sq(300, 10) },
  ])
  assert.deepEqual(shapes.map((s) => s.label), ['12', '12 (2)', 'Unnumbered 1', 'Unnumbered 2'])
  assert.deepEqual(report.duplicates, ['12']); assert.deepEqual(report.unnumbered, ['Unnumbered 1', 'Unnumbered 2']); assert.equal(report.numbered, 2)
})
await test('overlapping outlines are reported, and the number of plots is capped', () => {
  const o = v.visionShapes([{ label: '1', points: sq(100, 100, 100) }, { label: '2', points: sq(120, 120, 100) }])
  assert.deepEqual(o.report.overlaps, [['1', '2']])
  const many = v.visionShapes(Array.from({ length: v.VISION_MAX_PLOTS + 5 }, (_, i) => ({ label: String(i + 1), points: sq((i % 20) * 48, Math.floor(i / 20) * 48, 40) })))
  assert.equal(many.shapes.length, v.VISION_MAX_PLOTS); assert.equal(many.report.dropped.overLimit, 5)
})

const server = read('lib/plots/vision-server.ts')
await test('the Gemini call sends the picture and prompt, never leaks the key into errors, and handles refusals', async () => {
  const { askGemini } = jiti('../lib/plots/vision-server.ts')
  let seen
  const ok = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"plots":[]}' }] }, finishReason: 'STOP' }] }), { status: 200 }) }
  const a = await askGemini({ key: 'SECRET-KEY', model: 'm-1' }, new Uint8Array([1, 2, 3]), ok)
  assert.equal(a.text, '{"plots":[]}')
  assert.match(seen.url, /models\/m-1:generateContent$/); assert.doesNotMatch(seen.url, /SECRET-KEY/, 'key is a header, not in the URL')
  assert.equal(seen.init.headers['x-goog-api-key'], 'SECRET-KEY')
  const body = JSON.parse(seen.init.body)
  assert.equal(body.contents[0].parts[0].inline_data.mime_type, 'image/jpeg'); assert.equal(body.generationConfig.temperature, 0)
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
await test('route: staff with MFA, rate-limited, logged, and it saves a draft only (no approve/publish/link)', () => {
  const route = read('app/api/admin/plot-map-requests/[requestId]/vision/route.ts')
  assert.match(route, /authenticatePlatformAdmin\(\[\.\.\.CAN\.plotMapSetup\], true\)/)
  assert.match(route, /checkDistributedRateLimit/); assert.match(route, /logPlatformAction/); assert.match(route, /request_vision_run/)
  const code = (route + server).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.doesNotMatch(code, /go_live|goLive|publish|approve|plot_map_unit_links|unit_id/i, 'no approve/publish/link in code')
  assert.match(read('lib/plots/map-requests.ts'), /export async function persistDraft/)
})
await test('the button: PDF pages are drawn in the browser; shown for pictures and untraceable PDF pages; off without a key', () => {
  const ui = read('components/platform/MapRequestActions.tsx')
  assert.match(ui, /Run Rio Vision Extract \(AI\)/); assert.match(ui, /renderPageJpeg/); assert.match(ui, /disabled=\{!!busy \|\| !visionOn\}/)
  assert.match(ui, /kind === 'png' \|\| kind === 'jpeg' \|\| \(kind === 'pdf' && pageClosed < 3\)/)
  assert.match(read('app/platform/plot-maps/requests/[requestId]/page.tsx'), /visionOn=\{visionConfigured\(\)\}/)
})
await test('documented, and the provider is not shown to customers until it is switched on', () => {
  assert.match(read('docs/operations/ENVIRONMENT.md'), /REGROW_MODEL_GEMINI_VISION/)
  assert.match(read('lib/legal.ts'), /name: 'Google \(Gemini\)'[^}]*active: false/)
})
console.log(`Rio Vision Extract: ${n} checks passed.`)
