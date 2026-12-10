// Rio P2 measurements (lib/plots/measure.ts): written dimensions, areas, facings and road widths as printed on Indian
// layouts; the 1-edge scale and the scale implied by written dimensions; reconciliation with the inventory sheet.
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const M = jiti(path.join(root, 'lib/plots/measure.ts'))
const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} ≈ ${b}`)

test('areas in every unit a layout prints', () => {
  near(M.parseArea('133.33 Sq.Yds').sqft, 1200)
  near(M.parseArea('133.33 SQ. YDS').sqft, 1200)
  near(M.parseArea('200 Syds').sqft, 1800)
  near(M.parseArea('1,200 sft').sqft, 1200)
  near(M.parseArea('1200 Sq.Ft.').sqft, 1200)
  near(M.parseArea('111.48 Sq.M').sqft, 1200, 0.002)
  near(M.parseArea('5 Guntas').sqft, 5445)
  near(M.parseArea('2 acres').sqft, 87120)
  near(M.parseArea('267 Gajs').sqft, 2403)
  assert.equal(M.parseArea('Plot 45'), null)
  assert.equal(M.parseArea('200'), null, 'a bare number is not an area')
  near(M.parseArea('200', 'sqyd').sqft, 1800, 0.001)
})

test('dimensions: feet, inches, metres, four sides, a trailing unit', () => {
  assert.deepEqual(M.parseDimensions("30'x40'"), { sidesFt: [30, 40], areaSqft: 1200 })
  assert.deepEqual(M.parseDimensions('30 X 40'), { sidesFt: [30, 40], areaSqft: 1200 })
  assert.deepEqual(M.parseDimensions("60' × 100'"), { sidesFt: [60, 100], areaSqft: 6000 })
  near(M.parseDimensions(`30'-6" x 40'`).sidesFt[0], 30.5)
  near(M.parseDimensions('9.14m x 12.19m').areaSqft, 1199.3, 0.002)
  near(M.parseDimensions('30 x 40 ft').areaSqft, 1200)
  assert.equal(M.parseDimensions("30'x40'x32'x41'").sidesFt.length, 4)
  near(M.parseDimensions("30'x40'x32'x41'").areaSqft, 31 * 40.5)
  assert.equal(M.parseDimensions('Plot 12'), null)
  assert.equal(M.parseDimensions('30x40x50'), null)
})

test('facing and road widths', () => {
  assert.equal(M.parseFacing('East'), 'E'); assert.equal(M.parseFacing('E-Facing'), 'E')
  assert.equal(M.parseFacing('North East'), 'NE'); assert.equal(M.parseFacing('N.E.'), 'NE'); assert.equal(M.parseFacing('south-west facing'), 'SW')
  assert.equal(M.parseFacing('Park'), null); assert.equal(M.parseFacing(''), null)
  assert.equal(M.parseRoadWidth("40' WIDE ROAD"), 40); assert.equal(M.parseRoadWidth('30 FT RD'), 30)
  near(M.parseRoadWidth('12 M ROAD'), 39.37); assert.equal(M.parseRoadWidth("ROAD 33'"), 33)
  assert.equal(M.parseRoadWidth('Plot 40'), null); assert.equal(M.parseRoadWidth('2 ROAD'), null, 'too narrow to be a road')
})

test('attrs: AI text is parsed; client input is cleaned and bounded', () => {
  const a = M.attrsFromText({ dims: "30'x40'", area: '133.33 Sq.Yds', facing: 'East', road: "40' road" })
  assert.deepEqual(a, { dims: "30'x40'", sidesFt: [30, 40], areaText: '133.33 Sq.Yds', areaSqft: 1199.97, facing: 'E', roadFt: 40 })
  assert.equal(M.attrsFromText({ dims: '30x40' }).areaSqft, 1200, 'area from dimensions when none is printed')
  assert.deepEqual(M.cleanAttrs({ dims: 'x'.repeat(99), areaSqft: -4, facing: 'Up', evil: '<script>', sidesFt: [1, 2, 3], corner: 'yes' }), { dims: 'x'.repeat(40) })
  assert.deepEqual(M.cleanAttrs(null), {}); assert.deepEqual(M.cleanAttrs([1]), {})
  assert.ok(JSON.stringify(M.cleanAttrs({ dims: 'x'.repeat(99), areaText: 'y'.repeat(99), sidesFt: [1, 2, 3, 4], areaSqft: 1, facing: 'NE', roadFt: 30, corner: true })).length < M.ATTRS_MAX_BYTES)
})

test('scale from one edge: a 40 ft line 400 px long → 0.1 ft per px; areas follow', () => {
  const page = { width: 2000, height: 1000 }
  const s = M.scaleFromEdge([0.1, 0.5], [0.3, 0.5], 40, 'ft', page)
  near(s.ftPerPx, 0.1, 1e-9); assert.equal(s.source, 'edge'); assert.equal(s.ref.lengthFt, 40)
  // A 300×400 px plot = 30×40 ft = 1200 sq ft.
  const plot = [[0.1, 0.1], [0.25, 0.1], [0.25, 0.5], [0.1, 0.5]]
  near(M.measuredSqft(plot, s), 1200, 1e-6)
  assert.deepEqual(M.measuredSidesFt(plot, s), [30, 40, 30, 40])
  near(M.scaleFromEdge([0, 0], [0.5, 0], 12.192, 'm', page).ftPerPx, 0.04, 1e-6)
  assert.equal(M.scaleFromEdge([0.1, 0.1], [0.1001, 0.1], 40, 'ft', page), null, 'too short to trust')
  assert.equal(M.cleanScale(s, { width: 2000, height: 999 }), null, 'never applied to a different picture')
  assert.deepEqual(M.cleanScale(JSON.parse(JSON.stringify(s)), page), s)
})

test('scale from written dimensions: agreeing plots give it, with the spread; too few give none', () => {
  const page = { width: 1000, height: 1000 }
  const plot = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
  // 0.1 ft/px: a 30x40 plot is 300x400 px → 0.3×0.4 of the page; a 40x60 plot 0.4×0.6 (rotated: printed "60x40").
  const shapes = [
    { points: plot(0, 0, 0.3, 0.4), attrs: { sidesFt: [30, 40] } },
    { points: plot(0.3, 0, 0.3, 0.4), attrs: { sidesFt: [40, 30] } },
    { points: plot(0, 0.4, 0.6, 0.4), attrs: { sidesFt: [60, 40] } },
    { points: plot(0.6, 0, 0.31, 0.4), attrs: { sidesFt: [30, 40] } }, // drawn 3% off
  ]
  const s = M.scaleFromDimensions(shapes, page)
  near(s.ftPerPx, 0.1, 0.01); assert.equal(s.samples, 4); assert.ok(s.spread < 0.02)
  assert.equal(M.scaleFromDimensions(shapes.slice(0, 2), page), null)
})

test('reconcile: links first, then plot number; area, dims, facing and road checked; gaps both ways', () => {
  const page = { width: 1000, height: 1000 }
  const scale = M.scaleFromEdge([0, 0], [0.3, 0], 30, 'ft', page) // 0.1 ft/px
  const sq = (x) => [[x, 0], [x + 0.3, 0], [x + 0.3, 0.4], [x, 0.4]] // 30x40 = 1200 sq ft
  const plots = [
    { label: '1', points: sq(0), attrs: { areaSqft: 1200, sidesFt: [30, 40], facing: 'E', roadFt: 40 } },
    { label: 'Plot 2', points: sq(0.3), attrs: { areaSqft: 1200, facing: 'E' } },
    { label: '3', points: sq(0.6), attrs: {} },
    { label: '9', points: sq(0), attrs: {} },
    { label: 'Unnumbered 1', points: sq(0), attrs: {} },
    { label: 'X', points: sq(0), unitId: 'u4', attrs: { areaSqft: 1200 } },
  ]
  const units = [
    { id: 'u1', unit_number: 'P-1', area_value: 133.33, area_unit: 'sqyd', plot_dimensions: '30x40', facing: 'East', road_width_ft: 40 },
    { id: 'u2', unit_number: '2', area_value: 1500, area_unit: 'sqft', facing: 'West' },
    { id: 'u3', unit_number: '3', area_value: 160, area_unit: 'sqyd' },
    { id: 'u4', unit_number: '4', area_value: 1200, area_unit: 'sqft' },
    { id: 'u5', unit_number: '5', area_value: 1200, area_unit: 'sqft' },
  ]
  const r = M.reconcile(plots, units, scale)
  const row = (l) => r.rows.find((x) => x.label === l)
  assert.deepEqual(row('1').issues, []); assert.equal(row('1').unitId, 'u1')
  assert.deepEqual(row('Plot 2').issues.sort(), ['area', 'facing'])
  assert.deepEqual(row('3').issues, ['measured'], 'sheet 160 sq yd (1440 sq ft) vs 1200 measured from the outline')
  near(row('3').measuredSqft, 1200, 1e-6); near(row('3').sheetSqft, 1440, 1e-6)
  assert.deepEqual(row('9').issues, ['not_in_sheet'])
  assert.equal(row('X').unitId, 'u4', 'a confirmed link wins over the label'); assert.deepEqual(row('X').issues, [])
  assert.equal(row('Unnumbered 1'), undefined)
  assert.deepEqual(r.missingOnMap.map((u) => u.unit_number), ['5'])
  assert.equal(r.ok, 2); assert.equal(r.flagged, 3)
  // dims / facing / road each flagged on their own
  const one = M.reconcile([{ label: '1', points: sq(0), attrs: { areaSqft: 1200, sidesFt: [30, 45], facing: 'N', roadFt: 30 } }], units.slice(0, 1), null)
  assert.deepEqual(one.rows[0].issues.sort(), ['dims', 'facing', 'road'])
  assert.equal(one.rows[0].measuredSqft, null, 'no scale, nothing measured')
})

test('wiring: the workspace sees plot-by-plot sizes; staff see counts; scale writes are audited and draft-only', async () => {
  const fs = await import('node:fs')
  const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
  // Workspace preview: sizes come from the workspace's own inventory, scoped by org, and render in the approval step.
  const mr = read('lib/plots/map-requests.ts')
  assert.match(mr, /sizes = sizeCheck\(list, \(units \?\? \[\]\) as SheetUnit\[\], v\.measure/)
  assert.match(mr, /from\('inventory_items'\)\.select\('id, unit_number, area_value[^']*'\)\.eq\('org_id', orgId\)\.eq\('project_id', r\.project_id\)/)
  assert.match(read('components/plots/MapSetupRequest.tsx'), /<PlotSizeCheck sizes=\{preview\.sizes\} \/>/)
  // Staff Studio: counts only, never unit rows or numbers.
  const st = read('lib/plots/studio-server.ts')
  assert.match(st, /sheet: \{ ok: rec\.ok, flagged: [^}]*notInSheet: [^}]*missingOnMap: rec\.missingOnMap\.length \}/)
  assert.doesNotMatch(read('components/platform/MeasurePanel.tsx'), /unit_number|unitNumber/)
  // Scale: draft-only on the server, editable + mayDraw checked, audited in the route.
  assert.match(st, /if \(!editable\(v\)\) return fail\(409[\s\S]*?if \(!\(await mayDraw\(db, v\)\)\) return fail\(403/)
  assert.match(read('app/api/admin/plot-maps/versions/[versionId]/studio/route.ts'), /plot_map\.scale_set/)
  // Migration: attrs kept on save, measure frozen outside draft, function service-role only.
  const sql = read('supabase/migrations/20260145_plot_map_measurements.sql')
  assert.match(sql, /attrs = COALESCE\(a, attrs\)/)
  assert.match(sql, /OLD\.status NOT IN \('draft', 'rejected'\) AND NEW\.measure IS DISTINCT FROM OLD\.measure/)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.save_plot_map_shapes\(UUID, UUID, UUID, JSONB\) FROM PUBLIC, anon, authenticated/)
})

test('sizeCheck lists only disagreeing plots, with the unit number, capped', () => {
  const MR = jiti(path.join(root, 'lib/plots/map-requests.ts'))
  const pts = [[0, 0], [0.03, 0], [0.03, 0.04], [0, 0.04]]
  const units = [{ id: 'u1', unit_number: 'P-1', area_value: 133.33, area_unit: 'sqyd', facing: 'East' }, { id: 'u2', unit_number: '2', area_value: 200, area_unit: 'sqyd', facing: 'North' }]
  const s = MR.sizeCheck([
    { label: '1', points: pts, unit_id: null, attrs: { areaSqft: 1200, facing: 'E' } },
    { label: '2', points: pts, unit_id: null, attrs: { areaSqft: 1200, facing: 'W' } },
    { label: '9', points: pts, unit_id: null, attrs: {} },
  ], units, { scale: { ftPerPx: 1, width: 1000, height: 1000, source: 'edge' } }, { width: 1000, height: 1000 })
  assert.equal(s.checked, 3); assert.equal(s.ok, 1); assert.equal(s.scaled, true)
  assert.deepEqual(s.rows.map((r) => [r.label, r.unitNumber, [...r.issues].sort()]), [['2', '2', ['area', 'facing']], ['9', null, ['not_in_sheet']]])
  // A scale for another page size is ignored.
  assert.equal(MR.sizeCheck([], units, { scale: { ftPerPx: 1, width: 10, height: 10, source: 'edge' } }, { width: 1000, height: 1000 }).scaled, false)
})
