// tests/satellite-alignment.test.mjs — four-corner satellite alignment (lib/plots/satellite.ts, migration 20260151).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const S = await jiti.import(path.join(root, 'lib/plots/satellite.ts'))
let passed = 0
const test = (n, fn) => { fn(); passed++; console.log(`  ✓ ${n}`) }
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} vs ${b}`)
const ll = (lat, lng) => ({ lat, lng })
const SITE = S.defaultSatelliteCorners(ll(17.4, 78.3), '0 0 1000 500', 300)

test('defaults: aspect ratio kept, north up, about 300 m wide, centred on the site, valid', () => {
  assert.equal(S.cornerProblem(SITE), null)
  assert.equal(SITE.nw.lat, SITE.ne.lat); assert.equal(SITE.nw.lng, SITE.sw.lng)
  const [x, y] = S.toMetres(SITE.nw, SITE.se)
  near(x, 300, 0.01); near(y, 150, 0.01)
  const mid = S.unitToGps(SITE, 0.5, 0.5); near(mid.lat, 17.4, 1e-9); near(mid.lng, 78.3, 1e-9)
})

test('validation: missing, out of range, duplicate, too large, too small, crossed and mirrored are each refused with a reason', () => {
  assert.equal(S.cornerProblem(null), 'missing')
  assert.equal(S.cornerProblem({ nw: SITE.nw }), 'missing')
  assert.equal(S.cornerProblem({ ...SITE, ne: ll(91, 78.3) }), 'range')
  assert.equal(S.cornerProblem({ ...SITE, ne: ll(NaN, 78.3) }), 'range')
  assert.equal(S.cornerProblem({ ...SITE, se: SITE.ne }), 'duplicate')
  assert.equal(S.cornerProblem({ nw: ll(17.4, 78.3), ne: ll(17.4, 78.6), se: ll(17.1, 78.6), sw: ll(17.1, 78.3) }), 'too_large')
  assert.equal(S.cornerProblem({ nw: ll(17.4, 78.3), ne: ll(17.4, 78.30003), se: ll(17.39998, 78.30003), sw: ll(17.39998, 78.3) }), 'too_small')
  assert.equal(S.cornerProblem({ nw: SITE.nw, ne: SITE.se, se: SITE.ne, sw: SITE.sw }), 'crossed')
  assert.equal(S.cornerProblem({ nw: SITE.ne, ne: SITE.nw, se: SITE.sw, sw: SITE.se }), 'mirrored')
  for (const k of ['missing', 'range', 'too_small', 'too_large', 'crossed', 'mirrored', 'duplicate']) assert.ok(S.PROBLEM_TEXT[k].length > 10, k)
  assert.equal(S.cleanSatelliteCorners({ ...SITE, ne: ll(91, 78.3) }), null)
})

test('a small but real plot (about 10 m × 8 m) is accepted; a sliver is not', () => {
  const small = S.defaultSatelliteCorners(ll(17.4, 78.3), '0 0 100 80', 10)
  assert.equal(S.cornerProblem(small), null)
  assert.notEqual(S.cornerProblem(S.defaultSatelliteCorners(ll(17.4, 78.3), '0 0 100 1', 100)), null)
})

test('corners are rounded to 7 places and keep their lat/lng shape', () => {
  const c = S.cleanSatelliteCorners({ nw: ll(17.123456789, 78.1), ne: ll(17.123456789, 78.1005), se: ll(17.1229, 78.1005), sw: ll(17.1229, 78.1) })
  assert.equal(c.nw.lat, 17.1234568); assert.deepEqual(Object.keys(c), ['nw', 'ne', 'se', 'sw'])
})

test('projective transform: [0..1] corners land exactly on the four pins, even for a skewed (perspective) quad', () => {
  const skew = { nw: ll(17.4010, 78.3000), ne: ll(17.4012, 78.3030), se: ll(17.3990, 78.3022), sw: ll(17.3992, 78.3004) }
  assert.equal(S.cornerProblem(skew), null)
  for (const [k, [u, v]] of Object.entries({ nw: [0, 0], ne: [1, 0], se: [1, 1], sw: [0, 1] })) {
    const p = S.unitToGps(skew, u, v)
    near(p.lat, skew[k].lat, 1e-9, `${k} lat`); near(p.lng, skew[k].lng, 1e-9, `${k} lng`)
  }
})

test('projective transform: gps → [0..1] is the exact inverse, and the centre is inside', () => {
  const skew = { nw: ll(17.4010, 78.3000), ne: ll(17.4012, 78.3030), se: ll(17.3990, 78.3022), sw: ll(17.3992, 78.3004) }
  for (const [u, v] of [[0.25, 0.25], [0.5, 0.5], [0.9, 0.1], [0.1, 0.8], [1, 1], [0, 0]]) {
    const back = S.gpsToUnit(skew, S.unitToGps(skew, u, v))
    near(back[0], u, 1e-6, 'u'); near(back[1], v, 1e-6, 'v')
  }
  const out = S.gpsToUnit(skew, ll(17.45, 78.35)); assert.ok(out[0] > 1 || out[1] < 0 || out[0] < 0 || out[1] > 1, 'far away is off the layout')
})

test('rectangle: the projective result equals a plain affine placement (nothing is distorted when no skew is needed)', () => {
  const p = S.unitToGps(SITE, 0.25, 0.75)
  const [x, y] = S.toMetres(SITE.nw, p)
  near(x, 75, 0.01); near(y, 112.5, 0.01)
})

test('matrix3d: the drawing’s four corners map exactly onto four screen points (rotation, skew and perspective)', () => {
  const pts = [{ x: 10, y: 20 }, { x: 110, y: 70 }, { x: 150, y: 170 }, { x: -40, y: 120 }]
  const m = S.matrix3dFor('0 0 200 100', pts)
  const nums = m.match(/matrix3d\((.*)\)/)[1].split(',').map(Number)
  assert.equal(nums.length, 16)
  const [a, d, , g, b, e, , h, , , , , c, f] = nums
  const at = (X, Y) => { const w = g * X + h * Y + 1; return [(a * X + b * Y + c) / w, (d * X + e * Y + f) / w] }
  for (const [[X, Y], p] of [[[0, 0], pts[0]], [[200, 0], pts[1]], [[200, 100], pts[2]], [[0, 100], pts[3]]]) { const r = at(X, Y); near(r[0], p.x, 1e-6, 'x'); near(r[1], p.y, 1e-6, 'y') }
  assert.equal(S.matrix3dFor('0 0 0 0', pts), null)
})

test('legacy three-corner pins convert to four: the fourth completes the parallelogram; bad old data is dropped', () => {
  const old = { tl: [17.4, 78.3], tr: [17.4, 78.303], bl: [17.398, 78.3] }
  const c = S.fromLegacyCorners(old)
  assert.deepEqual(c.se, { lat: 17.398, lng: 78.303 })
  assert.deepEqual(c.nw, { lat: 17.4, lng: 78.3 }); assert.equal(S.cornerProblem(c), null)
  assert.equal(S.fromLegacyCorners({ tl: [0, 0], tr: [0, 1], bl: [0, 2] }), null, 'collinear')
  assert.equal(S.fromLegacyCorners(null), null)
})

test('opacity: clamped to 10–100%, default 85%, junk falls back to the default', () => {
  assert.equal(S.OPACITY_DEFAULT, 0.85)
  assert.equal(S.cleanOpacity(0.03), 0.1); assert.equal(S.cleanOpacity(7), 1); assert.equal(S.cleanOpacity(0.456), 0.46)
  assert.equal(S.cleanOpacity('x'), 0.85); assert.equal(S.cleanOpacity(undefined), 0.85); assert.equal(S.cleanOpacity(NaN), 0.85)
  assert.ok(S.isValidOpacity(0.1) && S.isValidOpacity(1) && !S.isValidOpacity(0.09) && !S.isValidOpacity(1.01))
})

test('manual coordinates: decimals, N/E markers, S/W signs; anything else is refused', () => {
  assert.deepEqual(S.parseCoordinates('17.4401, 78.3489'), ll(17.4401, 78.3489))
  assert.deepEqual(S.parseCoordinates('17.4401 78.3489'), ll(17.4401, 78.3489))
  assert.deepEqual(S.parseCoordinates('17.4401°N 78.3489°E'), ll(17.4401, 78.3489))
  assert.deepEqual(S.parseCoordinates('33.8S, 151.2E'), ll(-33.8, 151.2))
  assert.deepEqual(S.parseCoordinates('-12.5, -77.1'), ll(-12.5, -77.1))
  for (const bad of ['', 'hyderabad', '91, 10', '10, 181', '1,2,3', '<script>']) assert.equal(S.parseCoordinates(bad), null, bad)
})

test('recentre moves the layout to a new place and keeps its size and shape', () => {
  const moved = S.recentre(SITE, ll(18, 79))
  const mid = S.unitToGps(moved, 0.5, 0.5); near(mid.lat, 18, 1e-9); near(mid.lng, 79, 1e-9)
  const a = S.toMetres(SITE.nw, SITE.se), b = S.toMetres(moved.nw, moved.se)
  near(a[0], b[0], 0.5); near(a[1], b[1], 0.5)
})

test('Esri imagery: standard attribution and the official tile service', () => {
  assert.match(S.ESRI_ATTRIBUTION, /Esri/); assert.match(S.ESRI_TILES, /^https:\/\/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\/\{z\}\/\{y\}\/\{x\}$/)
})

test('database: four-corner column, opacity range and the conversion of old pins are in migration 20260151', () => {
  const sql = read('supabase/migrations/20260151_satellite_alignment.sql')
  assert.match(sql, /ADD COLUMN IF NOT EXISTS satellite_corners JSONB/); assert.match(sql, /satellite_opacity NUMERIC\(3, 2\) NOT NULL DEFAULT 0\.85/)
  assert.match(sql, /satellite_opacity BETWEEN 0\.10 AND 1\.00/); assert.match(sql, /ARRAY\['nw', 'ne', 'se', 'sw'\]/)
  assert.match(sql, /geo_corners IS NOT NULL AND satellite_corners IS NULL/); assert.match(sql, /'se', jsonb_build_object\('lat', round\(tr_lat \+ bl_lat - tl_lat/)
  assert.doesNotMatch(sql, /DROP COLUMN/, 'the old column stays for one release so the deploy window never queries a missing column')
  assert.doesNotMatch(read('lib/dal/plot-layouts.ts'), /geo_corners|geoCorners/, 'nothing reads the deprecated column')
})

test('wired: managers set it through the layout API (owner/admin/manager gate, add-on gate, audit), validated server-side', () => {
  const route = read('app/api/plot-layouts/[layoutId]/route.ts')
  assert.match(route, /satelliteCorners: z\.union\(\[z\.null\(\), z\.object\(\{ nw: LL, ne: LL, se: LL, sw: LL \}\)\.strict\(\)\]\)/)
  assert.match(route, /satelliteOpacity: z\.number\(\)\.min\(0\.1\)\.max\(1\)/)
  assert.match(route, /authorizeOrgAccess\(orgId, \['owner', 'admin', 'manager'\]\)/)
  assert.match(route, /change\.satelliteCorners === undefined && change\.satelliteOpacity === undefined/, 'pinning is never an offline-only change: the add-on must be active')
  const dal = read('lib/dal/plot-layouts.ts')
  assert.match(dal, /cornerProblem\(change\.satelliteCorners\)/); assert.match(dal, /Opacity must be between 10% and 100%/)
})

test('wired: Masterplan stays instant — Leaflet is imported only inside the lazy overlay, and the switch needs saved corners', () => {
  const plot = read('components/plots/PlotMap.tsx')
  assert.match(plot, /SatelliteOverlay = dynamic\(\(\) => import\('@\/components\/plots\/SatelliteOverlay'\)[\s\S]*?ssr: false/)
  assert.doesNotMatch(plot, /from 'leaflet'|import\('leaflet'\)/)
  assert.match(plot, /\{satellite && \(\s*<div role="group" aria-label="Map view"/); assert.match(plot, /useState<'masterplan' \| 'satellite'>\('masterplan'\)/)
  assert.match(plot, /onSatellite && satellite \?/); assert.match(plot, /onSelect=\{setSelected\}/, 'a plot tapped on satellite opens the same details / cost sheet panel')
  const overlay = read('components/plots/SatelliteOverlay.tsx')
  assert.match(overlay, /import\('leaflet'\)/); assert.match(overlay, /attribution: ESRI_ATTRIBUTION/); assert.match(overlay, /matrix3dFor/)
  const align = read('components/plots/SatelliteAlignment.tsx')
  assert.match(align, /\{open && \(/); assert.match(align, /dynamic\(\(\) => import\('@\/components\/plots\/SatelliteOverlay'\)/)
  assert.doesNotMatch(align, /nominatim|geocod|maps\.googleapis/i, 'place search is free: saved location, saved landmarks, typed coordinates')
  const pub = read('app/m/[token]/page.tsx')
  assert.match(pub, /satellite=\{map\.satelliteCorners && !embed \? \{ corners: map\.satelliteCorners, opacity: map\.satelliteOpacity \} : undefined\}/)
  assert.match(read('app/(dashboard)/[orgSlug]/projects/[projectId]/map/page.tsx'), /satellite=\{current\?\.satelliteCorners \? \{ corners: current\.satelliteCorners, opacity: current\.satelliteOpacity \} : undefined\}/)
})

console.log(`satellite-alignment: ${passed} passed`)
