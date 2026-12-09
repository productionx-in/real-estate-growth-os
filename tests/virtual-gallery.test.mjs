// tests/virtual-gallery.test.mjs — Virtual Sales Gallery B1: image limits and derivative sizing, which derivative a screen
// gets, the tap-slop rule, the colours buyers read, pinch on the map, and that every write goes through the plot-map gate.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const G = await jiti.import(path.join(root, 'lib/plots/gallery.ts'))
const { TAP_SLOP, isPan } = await jiti.import(path.join(root, 'lib/plots/gesture.ts'))
let passed = 0
function test(name, fn) { fn(); passed++; console.log(`  ✓ ${name}`) }
console.log('VIRTUAL SALES GALLERY (B1)')

const ORG = '11111111-1111-4111-8111-111111111111', PRJ = '22222222-2222-4222-8222-222222222222'

test('a 4K-class upload is stored at most 4096 px and a mobile copy at most 2048 px, aspect kept, never enlarged', () => {
  const s = G.aerialSizes(8000, 4500)
  assert.deepEqual(s.desktop, { width: 4096, height: 2304 })
  assert.deepEqual(s.mobile, { width: 2048, height: 1152 })
  const small = G.aerialSizes(1600, 900)
  assert.deepEqual(small.desktop, { width: 1600, height: 900 }); assert.deepEqual(small.mobile, { width: 1600, height: 900 })
  assert.equal(G.GALLERY_LIMITS.mobilePx, 2048); assert.equal(G.GALLERY_LIMITS.desktopPx, 4096)
})

test('the aerial must have the live map’s shape within 2%', () => {
  const page = { width: 3000, height: 2000 }
  assert.equal(G.aerialFits(page, { width: 6000, height: 4000 }), true)
  assert.equal(G.aerialFits(page, { width: 6000, height: 4100 }), false)
  assert.equal(G.aerialFits(page, { width: 4000, height: 6000 }), false)
  assert.equal(G.aerialFits({ width: 0, height: 0 }, { width: 10, height: 10 }), false)
})

test('phones get the mobile derivative; tablets and desktops get the large one; no mobile copy falls back', () => {
  assert.equal(G.pickAerial(390, 'big', 'small'), 'small')
  assert.equal(G.pickAerial(768, 'big', 'small'), 'small')
  assert.equal(G.pickAerial(1024, 'big', 'small'), 'big')
  assert.equal(G.pickAerial(390, 'big', null), 'big')
})

test('a gallery path is only the project’s own: other folders, traversal and odd names are refused', () => {
  const ok = `${ORG}/${PRJ}/aerial-abc123.webp`
  assert.equal(G.ownsGalleryPath(ORG, PRJ, ok), true)
  assert.equal(G.ownsGalleryPath(ORG, PRJ, `${ORG}/33333333-3333-4333-8333-333333333333/aerial-abc.webp`), false)
  assert.equal(G.ownsGalleryPath('33333333-3333-4333-8333-333333333333', PRJ, ok), false)
  assert.equal(G.ownsGalleryPath(ORG, PRJ, `${ORG}/${PRJ}/../x.webp`), false)
  assert.equal(G.ownsGalleryPath(ORG, PRJ, null), false)
  const names = G.aerialPaths(ORG, PRJ, 'abc123')
  assert.equal(G.ownsGalleryPath(ORG, PRJ, names.desktop), true); assert.equal(G.ownsGalleryPath(ORG, PRJ, names.mobile), true)
  assert.match(`tmp/${ORG}/${PRJ}`, G.GALLERY_TMP_PATH)
})

test('a tap is under 6 px of travel; anything further is a pan', () => {
  assert.equal(TAP_SLOP, 6)
  assert.equal(isPan(3, 4), false)   // 5 px
  assert.equal(isPan(6, 0), true)
  assert.equal(isPan(0, 5.9), false)
})

test('status colours: available emerald, on hold amber, booked rose, blocked slate — semantic tokens, no raw palette', () => {
  const src = read('components/plots/PlotMap.tsx')
  const m = src.match(/const GALLERY_COLOR[^=]*= (\{[^}]+\})/)
  assert.ok(m, 'GALLERY_COLOR exists')
  const map = Function(`return ${m[1]}`)()
  assert.equal(map.available, 'var(--success)'); assert.equal(map.on_hold, 'var(--warning)')
  assert.equal(map.booked, 'var(--danger)'); assert.equal(map.blocked, 'var(--foreground-subtle)')
  assert.doesNotMatch(m[1], /#[0-9a-f]{3,6}|emerald|rose|amber|slate/i)
  assert.match(src, /palette === 'gallery'/)
})

test('the plot map handles two-finger pinch (zoom about the midpoint) without selecting a plot', () => {
  const src = read('components/plots/PlotMap.tsx')
  assert.match(src, /pointers = useRef\(new Map/)
  assert.match(src, /pinch\.current = \{ dist/)
  assert.match(src, /if \(pinch\.current\) \{ if \(pointers\.current\.size < 2\) pinch\.current = null; endDrag\(\); return \}/)
  assert.match(src, /touch-none/)
})

test('every gallery write goes through the plot-map gate, is rate-limited and strictly validated', () => {
  const route = read('app/api/plot-maps/gallery/route.ts')
  assert.match(route, /gatePlotMapWrite\(b\.orgId/)
  assert.match(route, /checkDistributedRateLimit/)
  assert.equal((route.match(/\.strict\(\)/g) ?? []).length, 4)
  assert.match(route, /eq\('org_id', b\.orgId\)/)
  const gate = read('lib/plots/gate.ts')
  assert.match(gate, /\['owner', 'admin', 'manager'\]/)
})

test('the aerial is converted server-side to WebP, metadata stripped, bomb-guarded, and old files are removed', () => {
  const srv = read('lib/plots/gallery-server.ts')
  assert.match(srv, /\.webp\(\{ quality/)
  assert.match(srv, /limitInputPixels: GALLERY_LIMITS\.maxInputPixels/)
  assert.match(srv, /GALLERY_TMP_PATH\.test\(a\.path\)/)
  assert.match(srv, /startsWith\(`\$\{galleryTmpDir\(a\.orgId\)\}\//)
  assert.match(srv, /aerialFits\(a\.page/)
  assert.match(srv, /ownsGalleryPath\(a\.orgId, a\.projectId/)
  assert.doesNotMatch(srv, /withMetadata/)
})

test('the migration is additive, private, server-only and tenant-checked', () => {
  const sql = read('supabase/migrations/20260142_virtual_sales_gallery.sql')
  assert.match(sql, /'gallery-assets', 'gallery-assets', false/)
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
  assert.match(sql, /REVOKE ALL ON public\.project_gallery FROM PUBLIC, anon, authenticated/)
  assert.match(sql, /GRANT SELECT, INSERT, UPDATE ON public\.project_gallery TO service_role/)
  assert.match(sql, /p\.id = NEW\.project_id AND p\.org_id = NEW\.org_id/)
  assert.doesNotMatch(sql, /DROP TABLE|DROP COLUMN|DELETE FROM/i)
  assert.doesNotMatch(sql, /bytea/i)
})

test('the tab shows only when switched on or an aerial exists; the plot map stays the default', () => {
  const page = read('app/(dashboard)/[orgSlug]/projects/[projectId]/map/page.tsx')
  assert.match(page, /const hasGallery = galleryVisible\(gallery\) && !!live/)
  assert.match(page, /const showGallery = hasGallery && view === 'gallery'/)
  assert.match(page, /Interactive Plot Map/); assert.match(page, /Virtual Sales Gallery/)
})

console.log(`\nVirtual Sales Gallery: ${passed} checks passed.`)
