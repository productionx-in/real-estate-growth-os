// tests/gallery-turntable-pins.test.mjs — Virtual Sales Gallery follow-ups: the drag-to-spin turn-around (frame maths,
// storage names, count limits, server + API shape, keyboard access) and room pins placed by tapping the plan.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const T = await jiti.import(path.join(root, 'lib/plots/typology.ts'))
const G = await jiti.import(path.join(root, 'lib/plots/gallery.ts'))
let passed = 0
function test(name, fn) { fn(); passed++; console.log(`  ✓ ${name}`) }
console.log('GALLERY TURNTABLE + ROOM PINS')
const ORG = '11111111-1111-4111-8111-111111111111', PRJ = '22222222-2222-4222-8222-222222222222', VIS = '33333333-3333-4333-8333-333333333333'

test('files named frame2, frame10 are ordered numerically, not alphabetically', () => {
  const names = ['view-10.jpg', 'view-2.jpg', 'view-1.jpg', 'view-11.jpg']
  assert.deepEqual([...names].sort(T.naturalCompare), ['view-1.jpg', 'view-2.jpg', 'view-10.jpg', 'view-11.jpg'])
})

test('a dragged turn wraps around: one viewer width is one full turn, either way', () => {
  assert.equal(T.frameAfterDrag(0, 0, 600, 36), 0)
  assert.equal(T.frameAfterDrag(0, -600, 600, 36), 0, 'a full width left is a full turn')
  assert.equal(T.frameAfterDrag(0, 150, 600, 36), 27, 'a quarter right steps back nine frames, wrapping')
  assert.equal(T.frameAfterDrag(35, -17, 600, 36), (35 + 1) % 36)
  assert.equal(T.frameAfterDrag(5, 10, 0, 24), T.wrapFrame(5 - 240, 24), 'a zero-width viewer never divides by zero')
})

test('a turn-around is 24 to 36 pictures; frames are stored under the project folder and pass the path guard', () => {
  assert.equal(T.validFrameCount(23), false); assert.equal(T.validFrameCount(24), true); assert.equal(T.validFrameCount(36), true); assert.equal(T.validFrameCount(37), false)
  const prefix = T.turntablePrefix(ORG, PRJ, VIS, 'abc123def456')
  assert.equal(prefix, `${ORG}/${PRJ}/turn-33333333-abc123def456`)
  for (let i = 0; i < 36; i++) assert.equal(G.ownsGalleryPath(ORG, PRJ, T.frameName(prefix, i)), true, `frame ${i}`)
  assert.equal(T.frameName(prefix, 7).endsWith('-07.webp'), true)
  assert.equal(G.ownsGalleryPath(ORG, '44444444-4444-4444-8444-444444444444', T.frameName(prefix, 0)), false, 'another project cannot sign it')
  assert.ok(T.TURNTABLE_MAX_PX <= 1280)
})

test('a pin is the tap position as a fraction of the plan, clamped and rounded as stored', () => {
  const rect = { left: 100, top: 50, width: 400, height: 200 }
  assert.deepEqual(T.pinFromPoint(300, 150, rect), { x: 0.5, y: 0.5 })
  assert.deepEqual(T.pinFromPoint(0, 9999, rect), { x: 0, y: 1 })
  assert.deepEqual(T.pinFromPoint(101, 51, rect), { x: 0.0025, y: 0.005 })
  assert.equal(T.pinFromPoint(10, 10, { left: 0, top: 0, width: 0, height: 0 }), null)
  const rows = T.normaliseRooms([{ name: 'Living', pin: { x: 0.5, y: 0.25 } }, { name: 'Bed', pin: null }])
  assert.equal(rows[0].pin_x, 0.5); assert.equal(rows[0].pin_y, 0.25); assert.equal(rows[1].pin_x, null)
})

test('saving rooms keeps their pins: the admin sends each pin and the API accepts it', () => {
  const admin = read('components/gallery/TypologyAdmin.tsx')
  assert.match(admin, /note: r\.note \|\| null, pin: r\.pin/)
  assert.match(admin, /pinFromPoint\(/)
  assert.match(admin, /aria-label=\{r\.pin \? `Move the pin for/, 'pin buttons are labelled')
  assert.match(read('app/api/plot-maps/gallery/packs/route.ts'), /pin: z\.object/)
})

test('the turn-around is uploaded, replaced and removed only through the gated, audited, rate-limited packs route', () => {
  const route = read('app/api/plot-maps/gallery/packs/route.ts'), server = read('lib/plots/typology-server.ts')
  assert.match(route, /literal\('finishTurntable'\)/); assert.match(route, /literal\('clearTurntable'\)/)
  assert.match(route, /gatePlotMapWrite/)
  assert.match(server, /validFrameCount\(a\.items\.length\)/)
  assert.match(server, /gallery\.turntable_set/); assert.match(server, /gallery\.turntable_cleared/)
  assert.match(server, /ownsGalleryPath\(orgId, projectId, p\)/, 'frames are only signed or removed inside the project folder')
  assert.match(server, /same shape/, 'mixed shapes are refused')
  assert.match(server, /frameFiles\(a\.orgId, a\.projectId, turn\?\.frames_prefix/, 'deleting a unit type removes its frames')
})

test('the spin viewer is keyboard and reduced-motion friendly, and never autoplays', () => {
  const v = read('components/gallery/TurntableViewer.tsx')
  assert.match(v, /ArrowLeft/); assert.match(v, /ArrowRight/); assert.match(v, /type="range"/)
  assert.match(v, /prefers-reduced-motion: reduce/)
  assert.match(v, /useState\(false\)/); assert.doesNotMatch(v, /setSpin\(true\)\s*\n?\s*}, \[\]/)
  assert.match(v, /touch-pan-y/, 'vertical page scroll still works on touch')
})

test('the project map page shows the spin above the floor plans and gives the admin the plan previews', () => {
  const page = read('app/(dashboard)/[orgSlug]/projects/[projectId]/map/page.tsx')
  assert.match(page, /<TurntableViewer/); assert.match(page, /turntableUrls\(/); assert.match(page, /plans=\{/)
})
console.log(`\n${passed} passed`)
