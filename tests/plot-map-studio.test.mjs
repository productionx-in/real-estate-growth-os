// tests/plot-map-studio.test.mjs — PR 2b: the Console Studio (migration 20260138). Deterministic tools that work with
// Rio offline (Blender JSON / named-SVG import, QA, plot-number auto-link), the backdrop rules, lifecycle (pause /
// resume / archive / restore), fix drafts that keep the live map up, strict staff checks, and staff never seeing units.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }

const S = await jiti.import(path.join(root, 'lib/plots/studio.ts'))
const M = await jiti.import(path.join(root, 'lib/plots/match.ts'))
const sq = (x, y, s = 0.1) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]]

await test('Blender JSON: plots import with numbers and 0–1 outlines; bad ones are skipped with a reason', () => {
  const r = S.parseBlenderJson(JSON.stringify({ plots: [
    { plot_number: '12', area_sqyd: 200.456, polygon_2d_norm: sq(0.1, 0.1) },
    { plot_number: 'N13', polygon_2d_norm: [...sq(0.3, 0.1), [0.3, 0.1]] }, // closing corner repeated
    { plot_number: '14', polygon_2d_norm: sq(0.9, 0.9, 0.3) },             // off the page
    { plot_number: '', polygon_2d_norm: sq(0.5, 0.5) },
    { plot_number: '15', polygon_2d_norm: [[0, 0], [0.1, 0.1]] },
    { plot_number: '12', polygon_2d_norm: sq(0.6, 0.6) },                  // number used twice
  ] }))
  assert.deepEqual(r.shapes.map((s) => s.label), ['12', 'N13'])
  assert.equal(r.shapes[0].areaSqyd, 200.46)
  assert.equal(r.shapes[1].points.length, 4)
  assert.equal(r.total, 6)
  assert.deepEqual(r.skipped.map((s) => s.reason).sort(), ['fewer than 3 corners', 'no plot number', 'number used twice', 'outside the page (0 to 1)'])
})

await test('Blender JSON: unreadable or wrongly shaped files are refused with a clear message', () => {
  assert.throws(() => S.parseBlenderJson('{oops'), /not valid JSON/)
  assert.throws(() => S.parseBlenderJson('{"shapes": []}'), /Expected \{ "plots"/)
  assert.throws(() => S.parseBlenderJson('{"plots": [{"plot_number": "1", "polygon_2d_norm": "x"}]}'), /No plot could be imported/)
  assert.throws(() => S.parseBlenderJson(JSON.stringify({ plots: Array.from({ length: 2001 }, () => ({})) })), /At most 2000/)
})

await test('named SVG: plot shapes are placed by the viewBox; unnamed shapes are background', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
    <rect id="N12" x="20" y="10" width="20" height="20"/>
    <polygon id="Plot-13" points="60,10 80,10 80,30 60,30"/>
    <path id="P14" d="M100 10 L120 10 L120 30 L100 30 Z"/>
    <rect x="0" y="0" width="200" height="100" fill="#eeeeee"/>
  </svg>`
  const r = S.parseSvgImport(svg)
  assert.deepEqual(r.shapes.map((s) => s.label).sort(), ['N12', 'P14', 'Plot-13'].sort())
  const n12 = r.shapes.find((s) => s.label === 'N12')
  assert.deepEqual(n12.points[0], [0.1, 0.1])
  assert.deepEqual(n12.points[2], [0.2, 0.3])
  assert.throws(() => S.parseSvgImport('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="1" y="1" width="2" height="2"/></svg>'), /No named plots/)
})

await test('merge keeps a plot’s id while its number is unchanged (so a confirmed unit link survives); replace drops the rest', () => {
  const existing = [{ id: 'a', label: '12', kind: 'polygon', points: sq(0, 0) }, { id: 'b', label: '13', kind: 'polygon', points: sq(0.2, 0) }]
  const imported = [{ label: '12', points: sq(0.01, 0.01) }, { label: '20', points: sq(0.5, 0.5) }]
  const m = S.mergeImport(existing, imported, 'merge')
  assert.deepEqual(m.shapes.map((s) => [s.id ?? null, s.label]).sort(), [['a', '12'], ['b', '13'], [null, '20']].sort())
  assert.deepEqual([m.added, m.updated, m.removed], [1, 1, 0])
  const r = S.mergeImport(existing, imported, 'replace')
  assert.deepEqual(r.shapes.map((s) => s.id ?? null).sort(), ['a', null].sort())
  assert.equal(r.removed, 1)
})

await test('Rio QA Check: overlaps, duplicate numbers, unnumbered, outside the page and crossing outlines', () => {
  const qa = S.studioQa([
    { label: '1', points: sq(0, 0, 0.2) }, { label: '2', points: sq(0.1, 0.1, 0.2) },         // overlap
    { label: '3', points: sq(0.5, 0.5) }, { label: '3', points: sq(0.7, 0.7) },               // duplicate
    { label: 'Unnumbered 1', points: sq(0.5, 0.0) },
    { label: '9', points: [[0.9, 0.9], [1.2, 0.9], [1.2, 1.2]] },                            // outside
    { label: '10', points: [[0.3, 0.6], [0.4, 0.7], [0.4, 0.6], [0.3, 0.7]] },                 // bow-tie
  ], { linked: 1, matchable: 2, unmatched: 3 })
  assert.deepEqual(qa.overlaps, [['1', '2']])
  assert.deepEqual(qa.duplicates, ['3'])
  assert.deepEqual(qa.unnumbered, ['Unnumbered 1'])
  assert.deepEqual(qa.outOfBounds, ['9'])
  assert.deepEqual(qa.crossing, ['10'])
  assert.equal(qa.ok, false)
  assert.deepEqual(qa.links, { linked: 1, matchable: 2, unmatched: 3 })
  assert.equal(S.studioQa([{ label: 'A1', points: sq(0, 0) }]).ok, true)
})

await test('auto-link by plot number: 12, N12, P-12, Plot No. 12 and 111/A; block letters stay strict; ambiguity links nothing', () => {
  const units = [{ id: 'u12', unit_number: '12' }, { id: 'n12', unit_number: 'N12' }, { id: 'a111', unit_number: '111/A' }, { id: 'u30', unit_number: 'P-30' }]
  const r = M.matchShapes(['P-12', 'N-12', '111 A', 'Plot No. 30', 'S12'], units)
  assert.deepEqual(Object.fromEntries(r.links.map((l) => [l.shapeKey, l.unitId])), { 'N-12': 'n12', '111 A': 'a111', 'P-12': 'u12', 'Plot No. 30': 'u30' })
  assert.deepEqual(r.unmatchedShapes, ['S12'])
  // Two plots that both loosen to "12" never take the same unit.
  const amb = M.matchShapes(['P12', 'No 12'], [{ id: 'u12', unit_number: '12' }])
  assert.equal(amb.links.length, 0)
  assert.equal(S.looseKey('Plot No. 12'), '12'); assert.equal(S.looseKey('N12'), 'N12'); assert.equal(S.plotKey('111/A'), '111A')
})

await test('backdrop: PNG/JPG/WebP up to 15 MB, framed like the page (within 2%)', () => {
  assert.equal(S.BACKDROP_LIMITS.bytes, 15 * 1024 * 1024)
  assert.deepEqual([...S.BACKDROP_LIMITS.types], ['image/png', 'image/jpeg', 'image/webp'])
  assert.equal(S.backdropFits({ width: 4000, height: 3000 }, { width: 2000, height: 1500 }), true)
  assert.equal(S.backdropFits({ width: 4000, height: 3000 }, { width: 2000, height: 1520 }), true)
  assert.equal(S.backdropFits({ width: 4000, height: 3000 }, { width: 1920, height: 1080 }), false)
  const srv = read('lib/plots/studio-server.ts')
  assert.match(srv, /fit: 'fill'/) // stored at the page's exact size: 1:1 behind the SVG viewBox
  assert.match(srv, /\['png', 'jpeg', 'webp'\]\.includes\(meta\.format\)/) // the bytes decide, not the name
})

await test('migration: lifecycle only through the definer function; backdrop and fix drafts guarded; all server-only', () => {
  const m = read('supabase/migrations/20260138_plot_map_studio.sql')
  assert.match(m, /CHECK \(status IN \('draft', 'published', 'paused', 'archived'\)\)/)
  assert.match(m, /current_setting\('regrow\.plot_lifecycle', true\)/)
  assert.match(m, /backdrop changes only on a draft/)
  assert.match(m, /regexp_replace\(NEW\.image_path, 'page\\\.png\$', 'backdrop\.png'\)/)
  assert.match(m, /t\.status = 'in_progress' AND t\.kind IN \('issue_report', 'map_update'\)/)
  for (const f of ['plot_layout_lifecycle(UUID, UUID, UUID, TEXT, TEXT, UUID)', 'plot_map_create_fix_draft(UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT)', 'plot_map_publish_fix(UUID, UUID, UUID, TEXT)']) {
    assert.ok(m.includes(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, authenticated`), f)
    assert.ok(m.includes(`GRANT EXECUTE ON FUNCTION public.${f} TO service_role`), f)
  }
  assert.doesNotMatch(m, /TO (anon|authenticated)/)
  assert.match(m, /'plot_map_update'\)\);/)
})

await test('every Studio route requires a staff role that may set up maps, with MFA, and is rate-limited and logged', () => {
  for (const f of ['app/api/admin/plot-maps/versions/[versionId]/studio/route.ts', 'app/api/admin/plot-maps/layouts/[layoutId]/route.ts', 'app/api/admin/plot-map-tickets/[ticketId]/route.ts']) {
    const s = read(f)
    assert.match(s, /authenticatePlatformAdmin\(\[\.\.\.CAN\.plotMapSetup\], true\)/, f)
    assert.match(s, /checkDistributedRateLimit/, f)
    assert.match(s, /logPlatformAction/, f)
  }
  assert.match(read('app/api/admin/plot-map-tickets/[ticketId]/route.ts'), /'fix_draft', 'publish_fix'/)
})

await test('staff never see units: QA returns counts only; Studio UI shows no unit numbers; Rio Assist is Console-only', () => {
  const srv = read('lib/plots/studio-server.ts')
  assert.match(srv, /studioQa\(list, \{ linked: list\.length - open\.length, matchable: m\.links\.length, unmatched: m\.unmatchedShapes\.length \}\)/)
  const panel = read('components/platform/MapStudioPanel.tsx')
  assert.doesNotMatch(panel, /unit_number|unitNumber/)
  // Nothing in the workspace app or the client chat imports the Studio.
  const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])
  for (const f of [...walk('app/(dashboard)'), ...walk('components/support'), ...walk('lib/support')].filter((f) => /\.(ts|tsx)$/.test(f))) {
    assert.doesNotMatch(read(f), /MapStudioPanel|studio-server|MapLayoutActions/, f)
  }
})

await test('fix drafts keep the live map up; publishing a fix keeps a paused map paused; customers hear about it', () => {
  const m = read('supabase/migrations/20260138_plot_map_studio.sql')
  assert.match(m, /IF l\.status = 'paused' THEN UPDATE public\.plot_layouts SET status = 'paused'/)
  assert.match(m, /FROM public\.plot_map_shapes WHERE version_id = src\.id/) // outlines and confirmed links copied
  const srv = read('lib/plots/studio-server.ts')
  assert.match(srv, /store\.copy\(src\.image_path, page\)/)
  assert.match(srv, /email: \{ kind: 'plot_map_update'/)
  assert.match(read('lib/email/customer.ts'), /plot_map_update: \(o:/)
})

await test('customer page: paused maps are explained, not shown as live; buyer links read only published maps', () => {
  const page = read('app/(dashboard)/[orgSlug]/projects/[projectId]/map/page.tsx')
  assert.match(page, /const visible = all\.filter\(\(l\) => l\.status === 'published' && !floorPlanLayouts\.has\(l\.id\)\)/)
  assert.match(page, /paused\.length > 0/)
  assert.match(read('lib/dal/plot-layouts.ts'), /\.eq\('status', 'published'\)/)
  assert.match(read('lib/dal/plot-map-publishing.ts'), /v\.backdrop_path \?\? v\.image_path/)
})

await test('queue tabs and editor tools match the Studio spec', () => {
  const q = read('app/platform/plot-maps/requests/page.tsx')
  for (const t of ['New Uploads', 'In Progress', 'Client Change Requests', 'Live Issue Reports', "'Published'", "'Archived'", 'SLA age', 'Linked units']) assert.ok(q.includes(t), t)
  const ed = read('components/plots/ShapeEditor.tsx')
  for (const t of ['label="Select"', 'label="Polygon"', 'label="Rectangle"', 'Duplicate', 'Delete plot']) assert.ok(ed.includes(t), t)
  const acts = read('components/platform/MapRequestActions.tsx')
  assert.match(acts, /Rio Auto-Extract Plots/); assert.match(acts, /Send Draft to Client for Approval/)
  const la = read('components/platform/MapLayoutActions.tsx')
  for (const t of ['Disable / Pause', 'Approve removal &amp; archive', '1-Click Restore &amp; Make Live']) assert.ok(la.includes(t) || la.includes(t.replace('&amp;', '&')), t)
  assert.match(read('components/platform/MapTicketActions.tsx'), /Create Fix Draft from Live/)
  assert.match(read('components/platform/MapStudioPanel.tsx'), /Rio offline · manual mode/)
})

await test('on a staff fix draft (unit list hidden) copied links are not flagged as foreign; with units they still are', async () => {
  const G = await jiti.import(path.join(root, 'lib/plots/geometry.ts'))
  const shapes = [{ label: 'P1', kind: 'polygon', points: sq(0.1, 0.1), unitId: 'u1' }, { label: 'P2', kind: 'polygon', points: sq(0.1, 0.1), unitId: 'u1' }]
  const hidden = G.validateShapes(shapes, null)
  assert.deepEqual([hidden.errors, hidden.duplicateUnits, hidden.unmappedUnits], [[], [], []])
  assert.equal(hidden.overlaps.length, 1, 'geometry is still checked')
  assert.match(G.validateShapes(shapes, []).errors[0], /not in this project/)
  assert.match(read('components/plots/ShapeEditor.tsx'), /drawOnly \? null : units/)
})

console.log(`plot-map-studio: ${passed} passed`)
