// tests/plot-towers.test.mjs — PR 2c: tower, floor and stack from unit numbers (lib/plots/towers.ts): A-1402, T1-1402,
// 1402, G02 and friends; towers built from inventory (floors highest first); overlay lookup by stack for a floor
// plan bound to a floor range; the live cost (base + floor rise + PLC + GST). Also guards the migration and the UI wiring.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const T = await jiti.import(path.join(root, 'lib/plots/towers.ts'))
const { unitPremiums } = await jiti.import(path.join(root, 'lib/calculators/plc.ts'))
let passed = 0
const test = (name, fn) => { fn(); passed++; console.log(`  ✓ ${name}`) }

test('unit suffix parsing: A-1402, T1-1402, 1402, G02', () => {
  assert.deepEqual(T.parseUnitStack('A-1402', 14), { tower: 'A', floor: 14, stack: '2' })
  assert.deepEqual(T.parseUnitStack('A-1402', null), { tower: 'A', floor: 14, stack: '2' })
  assert.deepEqual(T.parseUnitStack('T1-1402', 14), { tower: '1', floor: 14, stack: '2' })
  assert.deepEqual(T.parseUnitStack('1402', 14), { tower: null, floor: 14, stack: '2' })
  assert.deepEqual(T.parseUnitStack('1402', null), { tower: null, floor: 14, stack: '2' })
  assert.deepEqual(T.parseUnitStack('G02', null), { tower: null, floor: 0, stack: '2' })
  assert.deepEqual(T.parseUnitStack('G02', 0), { tower: null, floor: 0, stack: '2' })
  assert.deepEqual(T.parseUnitStack('A1402', null), { tower: 'A', floor: 14, stack: '2' })
  assert.deepEqual(T.parseUnitStack('A-G02', null), { tower: 'A', floor: 0, stack: '2' })
  assert.deepEqual(T.parseUnitStack('0102', 1), { tower: null, floor: 1, stack: '2' })
  assert.deepEqual(T.parseUnitStack('101', null), { tower: null, floor: 1, stack: '1' })
  assert.deepEqual(T.parseUnitStack('', 3), { tower: null, floor: 3, stack: null })
})

test('stack keys ignore leading zeros, so floor-plan outline "01" matches flat 1401', () => {
  assert.equal(T.normStack('01'), '1'); assert.equal(T.normStack('1'), '1'); assert.equal(T.normStack('12A'), '12A')
  assert.equal(T.parseUnitStack('1401', 14).stack, T.normStack('01'))
  assert.equal(T.normTower('Tower A'), 'A'); assert.equal(T.normTower('TOWER-A'), 'A'); assert.equal(T.normTower('Block B'), 'B')
  assert.equal(T.normTower('T1'), '1'); assert.equal(T.normTower('Tower 1'), '1'); assert.equal(T.normTower(null), null)
})

const unit = (unitNumber, o = {}) => ({ id: `u-${o.tower ?? ''}-${unitNumber}`, unitNumber, status: 'available', category: 'apartments', towerName: o.tower ?? null, floorNumber: o.floor ?? null, area: 1000, areaUnit: 'sqft', facing: null, corner: false, bhk: '3 BHK', price: null, rate: 6000, ...o })

test('towers are built from inventory: switcher order, floors highest first, flats by stack; plots never count', () => {
  const units = [
    unit('1401', { tower: 'Tower A', floor: 14 }), unit('1402', { tower: 'Tower A', floor: 14, status: 'booked' }), unit('0802', { tower: 'Tower A', floor: 8 }), unit('0801', { tower: 'Tower A', floor: 8 }),
    unit('G01', { tower: 'Tower A', floor: 0 }),
    unit('B-0301', { tower: 'Tower B' }), unit('B-0302', { tower: 'Tower B' }),
    unit('A-1403'), // no tower/floor stored: both come from the number
    unit('101', { category: 'plotted_developments' }), unit('Shop-x', { category: 'commercial_sale' }),
  ]
  const set = T.buildTowers(units)
  assert.deepEqual(set.towers.map((t) => t.key), ['A', 'B'])
  const a = set.towers[0]
  assert.deepEqual(a.floors.map((f) => f.floor), [14, 8, 0])
  assert.deepEqual(a.floors[0].units.map((u) => u.unitNumber), ['1401', '1402', 'A-1403'])
  assert.deepEqual(a.floors[1].units.map((u) => u.stack), ['1', '2'])
  assert.equal(a.floors[2].label, 'Ground'); assert.equal(a.floors[1].label, 'Floor 08')
  assert.deepEqual(T.towerStacks(a), ['1', '2', '3'])
  assert.equal(set.towers[1].floors[0].floor, 3)
  assert.equal(set.towers.flatMap((t) => t.floors.flatMap((f) => f.units)).some((u) => u.unitNumber === '101'), false, 'a plot is not a flat')
})

test('a floor plan bound to floors 2..14 overlays each floor by stack', () => {
  const units = []
  for (let f = 2; f <= 14; f++) for (const s of ['01', '02']) units.push(unit(`${f}${s}`.padStart(4, '0'), { tower: 'Tower A', floor: f, status: f === 14 && s === '02' ? 'sold' : 'available' }))
  const a = T.buildTowers(units).towers[0]
  assert.equal(T.unitAt(a, 14, '02').status, 'sold')
  assert.equal(T.unitAt(a, 14, '01').status, 'available')
  assert.equal(T.unitAt(a, 9, '01').unitNumber, '0901')
  assert.equal(T.unitAt(a, 20, '01'), null); assert.equal(T.unitAt(a, 9, '07'), null); assert.equal(T.unitAt(a, 9, null), null)
  assert.equal(T.inFloorRange(2, 2, 14), true); assert.equal(T.inFloorRange(14, 2, 14), true); assert.equal(T.inFloorRange(1, 2, 14), false); assert.equal(T.inFloorRange(15, 2, 14), false)
  assert.equal(T.inFloorRange(5, null, null), false)
})

test('live cost: base + floor rise + PLC + GST in rupees', () => {
  const plc = { cornerPerArea: 100, eastFacingPerArea: 0, northFacingPerArea: 0, floorRisePerFloorPerArea: 20, floorRiseFrom: 2 }
  const premiums = unitPremiums({ isCorner: true, facing: null, floor: 14 }, plc)
  const c = T.liveCost({ area: 1000, rate: 6000 }, premiums, { gstPct: 5, stampDutyPct: 0, registrationPct: 0, charges: [{ label: 'Parking', kind: 'fixed', amount: 200000 }] })
  assert.equal(c.base, 6_000_000)
  assert.equal(c.floorRise, 13 * 20 * 1000) // floors 2..14 = 13 steps
  assert.equal(c.plc, 100_000)
  assert.equal(c.other, 200_000)
  assert.equal(c.gst, (6_000_000 + 260_000 + 100_000 + 200_000) * 0.05)
  assert.equal(c.total, 6_560_000 + c.gst)
})

test('wiring: migration, Console binding, customer view and the 3D / 2D / floor-plan views', () => {
  const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
  const mig = read('supabase/migrations/20260140_plot_map_tower_floor_plans.sql')
  assert.match(mig, /view_type\s+TEXT NOT NULL DEFAULT 'masterplan'/); assert.match(mig, /tower_floor_plan/); assert.match(mig, /floor_from <= floor_to/)
  assert.match(mig, /guard_plot_map_version_tower/)
  const view = read('components/plots/TowerView.tsx')
  assert.match(view, /rotateX\(55deg\) rotateZ\(-35deg\)/); assert.match(view, /perspective:1600px/); assert.match(view, /translateZ\(10px\)/)
  assert.match(view, /motion-safe:/); assert.match(view, /3D Stack/); assert.match(view, /2D Grid/); assert.match(view, /Floor Plan/); assert.match(view, /sticky left-0/); assert.match(view, /100dvh/)
  assert.match(read('app/(dashboard)/[orgSlug]/projects/[projectId]/map/page.tsx'), /<TowerView/)
  assert.match(read('app/api/admin/plot-maps/versions/[versionId]/studio/route.ts'), /floor_binding/)
})

console.log(`plot-towers: ${passed} checks passed`)
