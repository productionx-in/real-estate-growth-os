// Virtual Sales Gallery B2: typology pack rules (pure) and the migration's tenant guarantees (static).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createJiti } from 'jiti'
const jiti = createJiti(import.meta.url)
const t = jiti('../lib/plots/typology.ts')
const sql = readFileSync(new URL('../supabase/migrations/20260143_unit_type_visuals.sql', import.meta.url), 'utf8')

const rooms = t.normaliseRooms([
  { name: '  Master   Bedroom ', dimensions: "12'0\" x 14'0\"", areaSqft: 168, pin: { x: 1.4, y: -0.2 } },
  { name: '   ' },
  { name: 'Kitchen', areaSqft: 80.456, note: 'Utility attached' },
])
assert.equal(rooms.length, 2)
assert.equal(rooms[0].name, 'Master Bedroom')
assert.deepEqual([rooms[0].pin_x, rooms[0].pin_y], [1, 0], 'pins are clamped onto the plan')
assert.equal(rooms[1].area_sqft, 80.46)
assert.deepEqual([rooms[0].sort_order, rooms[1].sort_order], [0, 1])
assert.ok(t.normaliseRooms([{ name: 'Hall', areaSqft: -4 }]).error, 'a non-positive area is refused')
assert.ok(t.normaliseRooms(Array.from({ length: 41 }, (_, i) => ({ name: 'R' + i }))).error, 'more than 40 rooms is refused')
assert.equal(t.totalRoomArea(rooms), 248.46)
console.log('  ✓ Room Specifications are trimmed, bounded, clamped and ordered')

assert.equal(t.validFloorLabel('  Terrace '), 'Terrace')
assert.equal(t.validFloorLabel('   '), null)
assert.deepEqual([...t.DEFAULT_FLOOR_LABELS], ['Ground', 'First', 'Terrace'])
const p = t.planPaths('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', '33333333-aaaa-bbbb-cccc-dddddddddddd', '44444444-aaaa-bbbb-cccc-dddddddddddd', 'abc123')
assert.match(p.desktop, /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[A-Za-z0-9_.-]{1,80}$/, 'plan paths satisfy the table CHECK')
assert.match(p.mobile, /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[A-Za-z0-9_.-]{1,80}$/)
assert.deepEqual(t.planSizes(8000, 4000).desktop, { width: 4096, height: 2048 })
assert.deepEqual(t.planSizes(8000, 4000).mobile, { width: 2048, height: 1024 })
assert.deepEqual(t.planSizes(800, 400).desktop, { width: 800, height: 400 }, 'never enlarged')
console.log('  ✓ floor labels, plan storage names and derivative sizes')

assert.equal(t.frameName('o/p/turn-ab', 3), 'o/p/turn-ab-03.webp')
assert.ok(t.validFrameCount(24) && t.validFrameCount(36) && !t.validFrameCount(23) && !t.validFrameCount(37) && !t.validFrameCount(30.5))
assert.equal(t.wrapFrame(-1, 24), 23)
assert.equal(t.wrapFrame(24, 24), 0)
console.log('  ✓ turntable frames: 24-36, zero-padded names, wrap-around')

// Migration: server-only, tenant-guarded, additive.
for (const tbl of ['unit_type_visuals', 'unit_type_floors', 'unit_type_rooms']) {
  assert.ok(sql.includes(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY`), tbl + ' has RLS on')
}
assert.ok(/REVOKE ALL ON public\.unit_type_visuals, public\.unit_type_floors, public\.unit_type_rooms FROM PUBLIC, anon, authenticated/.test(sql), 'no client privileges')
assert.ok(/GRANT SELECT, INSERT, UPDATE, DELETE ON [^;]+ TO service_role/.test(sql))
assert.ok(sql.includes('guard_unit_type_visuals') && sql.includes('guard_inventory_visual_type'), 'cross-tenant links are refused in the database')
assert.ok(sql.includes('ALTER TABLE public.inventory_items_all ADD COLUMN IF NOT EXISTS visual_type_id') && sql.includes('CREATE OR REPLACE VIEW public.inventory_items'), 'new unit column goes on inventory_items_all, then the view is refreshed')
assert.ok(!/DROP TABLE|DROP COLUMN|DELETE FROM/i.test(sql.replace(/--.*$/gm, '')), 'additive only')
console.log('  ✓ migration 20260143: RLS on, server-only grants, tenant guards, additive')
console.log('Typology packs: 4 checks passed.')

// The API is strict, gated and rate-limited; the viewer lazy-loads plans and the page signs at most 30 per view.
const route = readFileSync(new URL('../app/api/plot-maps/gallery/packs/route.ts', import.meta.url), 'utf8')
assert.ok(route.includes('gatePlotMapWrite') && route.includes('checkDistributedRateLimit') && (route.match(/\.strict\(\)/g) ?? []).length >= 9, 'packs API: gated, rate-limited, strict input')
assert.ok(!/from\('storage'|createClient\(/.test(route), 'packs API uses only the server client')
const viewer = readFileSync(new URL('../components/gallery/FloorViewer.tsx', import.meta.url), 'utf8')
assert.ok(viewer.includes('loading="lazy"') && viewer.includes('role="tablist"') && viewer.includes('Room Specifications'), 'floor viewer: lazy plans, accessible tabs, room panel')
const page = readFileSync(new URL('../app/(dashboard)/[orgSlug]/projects/[projectId]/map/page.tsx', import.meta.url), 'utf8')
assert.ok(page.includes('signed < 30') && page.includes('<TypologyAdmin') && page.includes('<FloorViewer'), 'gallery tab shows unit types and caps signing')
console.log('  ✓ packs API is strict and gated; floor viewer is lazy and accessible; page wiring')
console.log('Typology wiring: 1 check passed.')
