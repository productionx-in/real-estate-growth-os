// Virtual Sales Gallery B3: 360° tour rules (pure), tap detection, and the migration/page's safety properties (static).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createJiti } from 'jiti'
const jiti = createJiti(import.meta.url)
const t = jiti('../lib/plots/tour.ts')
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
let n = 0
const test = (name, fn) => { fn(); n++ }

test('only a real 2:1 panorama of usable size is accepted', () => {
  assert.equal(t.isEquirect(4096, 2048), true)
  assert.equal(t.isEquirect(6000, 3000), true)
  assert.equal(t.isEquirect(6000, 3100), true, 'within 5%'); assert.equal(t.isEquirect(6000, 3200), false, 'beyond 5%')
  assert.equal(t.isEquirect(4000, 3000), false, 'a normal photo is not a panorama')
  assert.equal(t.isEquirect(1600, 800), false, 'too small')
  assert.equal(t.isEquirect(0, 0), false)
})
test('derivatives stay 2:1, desktop ≤4096 and mobile ≤2048, never enlarged', () => {
  const s = t.panoSizes(8000, 4000)
  assert.deepEqual(s.desktop, { width: 4096, height: 2048 })
  assert.deepEqual(s.mobile, { width: 2048, height: 1024 })
  const small = t.panoSizes(3000, 1500)
  assert.deepEqual(small.desktop, { width: 3000, height: 1500 })
  assert.equal(small.mobile.width, 2048)
})
test('scene names are trimmed and bounded; the scene count is capped', () => {
  assert.equal(t.validSceneName('  Living   room '), 'Living room')
  assert.equal(t.validSceneName('   '), null)
  assert.equal(t.validSceneName('x'.repeat(61)), null)
  assert.equal(t.canAddScene(11), true); assert.equal(t.canAddScene(12), false)
})
test('phones load the mobile copy; a tap is a pointer move under 6 px', () => {
  assert.equal(t.pickPano(390), 'mobile'); assert.equal(t.pickPano(1280), 'desktop')
  assert.equal(t.isTap(2, 3), true); assert.equal(t.isTap(6, 0), false); assert.equal(t.isTap(5, 5), false)
})
test('storage paths follow the gallery folder rule', () => {
  const p = t.panoPaths('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', 'ab12')
  assert.match(p.desktop, /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/pano-ab12\.webp$/); assert.match(p.mobile, /-m\.webp$/)
})
test('migration is server-only with a tenant guard and an off-by-default publish switch', () => {
  const sql = read('supabase/migrations/20260144_gallery_tour.sql')
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/); assert.match(sql, /REVOKE ALL ON public\.gallery_tour_scenes FROM PUBLIC, anon, authenticated/)
  assert.match(sql, /GRANT SELECT, INSERT, UPDATE, DELETE ON public\.gallery_tour_scenes TO service_role/)
  assert.match(sql, /guard_gallery_tour_scenes/); assert.match(sql, /tour_public BOOLEAN NOT NULL DEFAULT false/)
})
test('the public page 404s unless the microsite AND the tour are published, and is noindex', () => {
  const page = read('app/p/[projectSlug]/tour/page.tsx')
  assert.match(page, /getMicrositeBySlug/); assert.match(page, /!tour\.isPublic/); assert.match(page, /notFound\(\)/); assert.match(page, /index: false/)
})
test('the viewer library is imported on demand, not statically', () => {
  const v = read('components/gallery/TourViewer.tsx')
  assert.match(v, /await import\('@photo-sphere-viewer\/core'\)/)
  assert.doesNotMatch(v, /^import .* from '@photo-sphere-viewer\/core'/m)
})
test('the tour route is gated like the rest of the gallery and strict', () => {
  const r = read('app/api/plot-maps/gallery/tour/route.ts')
  assert.match(r, /gatePlotMapWrite/); assert.match(r, /\.strict\(\)/); assert.match(r, /checkDistributedRateLimit/)
})
console.log(`Gallery tour: ${n} checks passed.`)
