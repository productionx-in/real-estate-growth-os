// tests/plot-map-trace.test.mjs — PR A: managed plot-map set-up. The Rio Background Engine (lib/plots/trace/*) reads
// DXF, vector PDF and SVG layouts into plot outlines with their numbers, server-side and without AI; the request flow
// (lib/plots/map-requests.ts, migration 20260132, routes, Console and workspace screens) is gated as agreed.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }

// ── Fixtures ──────────────────────────────────────────────────────────────────────────────────────────────────
const enc = (s) => new TextEncoder().encode(s)
const g = (...pairs) => pairs.map(([c, v]) => `${c}\n${v}`).join('\n')
function lw(pts, closed = true, bulges = {}) {
  return g([0, 'LWPOLYLINE'], [8, 'PLOTS'], [90, pts.length], [70, closed ? 1 : 0]) + '\n' +
    pts.map(([x, y], i) => g([10, x], [20, y]) + (bulges[i] ? '\n' + g([42, bulges[i]]) : '')).join('\n')
}
const text = (x, y, s, h = 2) => g([0, 'TEXT'], [8, 'NUMBERS'], [10, x], [20, y], [40, h], [1, s])
const rect = (x, y, w = 20, h = 30) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
/** Six plots in a boundary: 1, 2, 3, 3 (duplicate), one without a number, and "Plot No. 5" written in MTEXT. */
function makeDxf() {
  const ents = [
    lw([[0, 0], [200, 0], [200, 100], [0, 100]]),               // site boundary → container / too large
    lw(rect(10, 10)), text(18, 24, '1'),
    lw(rect(40, 10)), text(48, 24, '2'),
    lw(rect(70, 10)), text(78, 24, '3'),
    lw(rect(100, 10)), text(108, 24, '3'),
    lw(rect(130, 10)),                                          // unnumbered
    lw(rect(160, 10)), g([0, 'MTEXT'], [8, 'NUMBERS'], [10, 162], [20, 26], [40, 2], [71, 1], [1, '{\\fArial;Plot No.\\P5}']),
    g([0, 'LINE'], [8, 'ROAD'], [10, 0], [20, 60], [11, 200], [21, 60]),
    text(90, 70, "30' ROAD"),
  ]
  return enc([g([999, 'test'], [0, 'SECTION'], [2, 'HEADER'], [0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES']), ...ents, g([0, 'ENDSEC'], [0, 'EOF'])].join('\n') + '\n')
}
/** A one-page vector PDF: a frame, eight 120×140 plots (number 3 written as split letters "1","2","A"). */
function makeVectorPdf(rot = 0) {
  let c = '0.5 w 20 20 560 360 re S\n'
  let n = 1
  for (let r = 0; r < 2; r++) for (let k = 0; k < 4; k++) {
    const x = 40 + k * 130, y = 40 + r * 160
    c += `q 1 0 0 1 ${x} ${y} cm 0 0 m 120 0 l 120 140 l 0 140 l h S Q\n`
    const label = n === 3 ? ['1', '2', 'A'] : [String(n)]
    let dx = 0
    for (const part of label) { c += `BT /F1 12 Tf ${x + 50 + dx} ${y + 65} Td (${part}) Tj ET\n`; dx += 6.67 }
    n++
  }
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] ${rot ? `/Rotate ${rot} ` : ''}/Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>`,
    `<< /Length ${c.length} >>\nstream\n${c}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const offs = []
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const x = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`
  return enc(out)
}
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200">
  <rect width="400" height="200" fill="#fff"/>
  <g transform="translate(10 10)">
    <path id="plot-A1" d="M0 0 H80 V100 H0 Z"/>
    <path d="M100 0 h80 v100 h-80 z"/><text x="130" y="55">A2</text>
    <polygon points="200,0 280,0 280,100 200,100"/><text x="230" y="55">A3</text>
  </g>
</svg>`

async function main() {
  const jiti = createJiti(import.meta.url, { alias: { '@': root } })
  const D = await jiti.import(path.join(root, 'lib/plots/trace/dxf.ts'))
  const P = await jiti.import(path.join(root, 'lib/plots/trace/pdf-vector.ts'))
  const S = await jiti.import(path.join(root, 'lib/plots/trace/svg-geom.ts'))
  const T = await jiti.import(path.join(root, 'lib/plots/trace/trace.ts'))
  const R = await jiti.import(path.join(root, 'lib/plots/trace/render.ts'))
  const M = await jiti.import(path.join(root, 'lib/plots/map-requests.ts'))

  console.log('PLOT MAP — RIO BACKGROUND ENGINE AND MANAGED SET-UP')

  await test('plot numbers: prefixes stripped, roads and words refused', () => {
    assert.equal(T.plotNumberOf('Plot No. 12'), '12')
    assert.equal(T.plotNumberOf('plot#7a'), '7A')
    assert.equal(T.plotNumberOf('N-46'), 'N-46')
    assert.equal(T.plotNumberOf('Villa 101'), '101')
    for (const t of ["30' ROAD", 'N', 'PARK', '240.5 SQ.YD', '', 'Plot']) assert.equal(T.plotNumberOf(t), null, t)
  })

  await test('simplify keeps outlines at or under the corner limit and keeps the ends', () => {
    const circle = Array.from({ length: 1000 }, (_, i) => [0.5 + 0.3 * Math.cos(i / 159.15), 0.5 + 0.3 * Math.sin(i / 159.15)])
    const s = T.simplify(circle, 200)
    assert.ok(s.length <= 200 && s.length >= 8)
    assert.deepEqual(s[0], circle[0]); assert.deepEqual(s.at(-1), circle.at(-1))
    const small = rect(0, 0, 1, 1); assert.equal(T.simplify(small, 200), small)
  })

  await test('DXF: binary DXF refused; formatting codes stripped; arcs from bulges end on the next corner', () => {
    assert.equal(D.looksLikeDxf(enc('AutoCAD Binary DXF\r\n\x1a\0')), false)
    assert.equal(D.looksLikeDxf(enc('0\nSECTION\n2\nENTITIES\n')), true)
    assert.equal(D.plainDxfText('{\\fArial|b1;Plot No.\\P12}'), 'Plot No. 12')
    const arc = D.bulgeArc([0, 0], [10, 0], 1)
    assert.ok(arc.length > 2); assert.deepEqual(arc.at(-1), [10, 0])
    assert.ok(Math.abs(Math.min(...arc.map((p) => p[1])) + 5) < 0.6 || Math.abs(Math.max(...arc.map((p) => p[1])) - 5) < 0.6, 'semicircle radius 5')
    assert.throws(() => D.parseDxf(enc('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n')))
  })

  await test('DXF → plots: boundary dropped, numbers matched, duplicate and unnumbered flagged, roads ignored', () => {
    const d = D.parseDxf(makeDxf())
    const t = T.traceDrawing(d)
    const labels = t.shapes.map((s) => s.label).sort()
    assert.equal(t.shapes.length, 6, JSON.stringify(labels))
    assert.ok(labels.includes('1') && labels.includes('2') && labels.includes('5'), JSON.stringify(labels))
    assert.ok(labels.includes('3') && labels.includes('3 (2)'), 'duplicate renamed')
    assert.ok(t.shapes.filter((s) => s.flags.includes('duplicate')).length === 2)
    assert.equal(t.shapes.filter((s) => s.flags.includes('unnumbered')).length, 1)
    assert.ok(!labels.includes("30' ROAD"))
    assert.equal(t.report.plots, 6); assert.deepEqual(t.report.duplicates, ['3']); assert.deepEqual(t.report.unnumbered, ['Unnumbered 1'])
    assert.ok(t.report.dropped.tooLarge + t.report.dropped.containers >= 1, 'boundary dropped')
    for (const s of t.shapes) for (const [x, y] of s.points) assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1)
    // y is flipped (DXF is y-up): all plots sit in the lower part of the drawing, which is the bottom of the image.
    assert.ok(t.shapes.every((s) => s.points.every(([, y]) => y > 0.5)))
  })

  await test('vector PDF → plots: split letters joined, frame dropped, /Rotate respected', async () => {
    const pages = await P.readPdfVectors(makeVectorPdf())
    assert.equal(pages.length, 1)
    assert.equal(pages[0].width, 600); assert.equal(pages[0].height, 400)
    const t = T.traceDrawing(pages[0].drawing)
    const labels = t.shapes.map((s) => s.label).sort()
    assert.deepEqual(labels, ['1', '12A', '2', '4', '5', '6', '7', '8'])
    assert.deepEqual(t.report.unnumbered, [])
    const rotated = await P.readPdfVectors(makeVectorPdf(90))
    assert.equal(rotated[0].width, 400); assert.equal(rotated[0].height, 600)
    assert.equal(T.traceDrawing(rotated[0].drawing).shapes.length, 8)
  })

  await test('SVG → plots: id names and text labels; background rectangle dropped', () => {
    const t = T.traceDrawing(S.svgDrawing(SVG))
    assert.deepEqual(t.shapes.map((s) => s.label).sort(), ['A1', 'A2', 'A3'])
    const flat = S.flattenPath('M0 0 C 10 0 10 10 0 10 Z')[0]
    assert.equal(flat.closed, true); assert.ok(flat.pts.length > 4)
    assert.deepEqual(S.parseTransform('translate(5 6)'), [1, 0, 0, 1, 5, 6])
  })

  await test('render: PNG page and thumbnail with no text drawn; size bounded', async () => {
    const d = D.parseDxf(makeDxf()); const t = T.traceDrawing(d)
    const svg = R.layoutSvg(d, t, R.pixelSize(t.page))
    assert.ok(!/<text|<script|href=/i.test(svg), 'no text, scripts or links in the rendered page')
    const r = await R.renderTrace(d, t)
    assert.ok(Math.max(r.width, r.height) <= 4096 && Math.min(r.width, r.height) >= 256)
    assert.deepEqual([...r.page.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47])
    assert.deepEqual([...r.thumb.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47])
  })

  await test('file kinds come from the bytes; DWG and renamed files explained', () => {
    assert.deepEqual(M.classifyMapFile(makeDxf(), 'layout.dxf'), { ok: true, kind: 'dxf' })
    assert.deepEqual(M.classifyMapFile(makeVectorPdf(), 'layout.pdf'), { ok: true, kind: 'pdf' })
    assert.deepEqual(M.classifyMapFile(enc(SVG), 'layout.svg'), { ok: true, kind: 'svg' })
    assert.match(M.classifyMapFile(enc('AC1032\0\0binary'), 'site.dwg').error, /DWG/)
    assert.match(M.classifyMapFile(makeVectorPdf(), 'layout.dxf').error, /really a PDF/)
    assert.equal(M.classifyMapFile(new Uint8Array(0), 'a.dxf').ok, false)
    assert.equal(M.classifyMapFile(enc('hello'), 'a.txt').ok, false)
  })

  await test('the engine uses no AI and no network', () => {
    for (const f of ['dxf', 'pdf-vector', 'svg-geom', 'trace', 'render', 'drawing']) {
      const src = read(`lib/plots/trace/${f}.ts`)
      assert.ok(!/rio\/providers|openai|gemini|anthropic|generativelanguage|fetch\(/i.test(src), f)
    }
    const mr = read('lib/plots/map-requests.ts')
    assert.ok(!/rio\/providers|openai|gemini|anthropic/i.test(mr))
  })

  await test('migration: private bucket, RLS, service-role grants, guarded statuses, go-live through the version actions', () => {
    const m = read('supabase/migrations/20260132_plot_map_setup_requests.sql')
    assert.match(m, /'plot-map-requests',\s*'plot-map-requests',\s*false/)
    assert.match(m, /ALTER TABLE public\.plot_map_setup_requests ENABLE ROW LEVEL SECURITY/)
    assert.match(m, /REVOKE ALL ON public\.plot_map_setup_requests FROM PUBLIC, anon, authenticated/)
    for (const fn of ['plot_map_staff_may_draw', 'plot_map_request_go_live', 'save_plot_map_shapes_as_staff'])
      assert.match(m, new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon, authenticated`), fn)
    for (const a of ["'submit'", "'qa_pass'", "'approve'", "'publish'"]) assert.ok(m.includes(`plot_map_version_action(${a}`) || m.includes(a), a)
    assert.match(m, /'plot_map\.request_live'/)
    assert.match(m, /unit_id IS NULL/, 'links only fill shapes without a unit')
  })

  await test('routes: workspace actions role-gated; Console needs the plot-map set-up permission; no staff publish', () => {
    const ws = read('app/api/plot-maps/requests/route.ts')
    assert.match(ws, /gatePlotMapWrite/); assert.match(ws, /rateLimit|limit/i)
    const one = read('app/api/plot-maps/requests/[requestId]/route.ts')
    assert.match(one, /go_live/); assert.match(one, /MAP_APPROVE_ROLES|'owner', 'admin'/)
    const staff = read('app/api/admin/plot-map-requests/[requestId]/route.ts')
    assert.match(staff, /authenticatePlatformAdmin\(\[\.\.\.CAN\.plotMapSetup\], true\)/)
    assert.ok(!/go_live|goLive|publish/.test(staff.replace(/\/\/.*$/gm, '')), 'staff cannot publish')
    assert.match(staff, /logPlatformAction/)
  })

  await test('workspace card: Approve & Go Live only for approvers; staff screens never show unit numbers', () => {
    const card = read('components/plots/MapSetupRequest.tsx')
    assert.match(card, /canApprove\s*\n?\s*\?\s*<Button onClick=\{\(\) => act\('go_live'\)\}/)
    assert.match(card, /Request Changes/)
    assert.match(card, /act\('changes'\)/, 'changes go back to the RE team with a note')
    const staffPage = read('app/platform/plot-maps/requests/[requestId]/page.tsx')
    assert.ok(!/inventory_items|unit_number|suggestions/.test(staffPage))
    assert.ok(!/inventory_items|unit_number/.test(read('components/platform/MapRequestActions.tsx')))
  })

  console.log(`\n${passed} passed`)
}

main().catch((e) => { console.error(e); process.exit(1) })
