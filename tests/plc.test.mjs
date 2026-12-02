// tests/plc.test.mjs — preferential location charges (lib/calculators/plc.ts) and their settings, and the unit quote
// that applies them (Share quote from the inventory drawer).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const { unitPremiums, DEFAULT_PLC } = await jiti.import(path.join(root, 'lib/calculators/plc.ts'))
const S = await jiti.import(path.join(root, 'lib/calculators/settings.ts'))
const F = await jiti.import(path.join(root, 'lib/calculators/finance.ts'))
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

const rules = { cornerPerArea: 300, eastFacingPerArea: 200, northFacingPerArea: 150, floorRisePerFloorPerArea: 25, floorRiseFrom: 2 }
assert.deepEqual(unitPremiums({ isCorner: false, facing: null, floor: null }, rules), [], 'nothing applies')
assert.deepEqual(unitPremiums({ isCorner: true, facing: 'East', floor: null }, rules).map((c) => c.label), ['Corner PLC', 'East-facing PLC'])
assert.deepEqual(unitPremiums({ isCorner: false, facing: 'north-east', floor: null }, rules).map((c) => c.label), ['East-facing PLC', 'North-facing PLC'], 'NE gets both')
assert.deepEqual(unitPremiums({ isCorner: false, facing: 'NW', floor: null }, rules).map((c) => c.label), ['North-facing PLC'])
assert.deepEqual(unitPremiums({ isCorner: false, facing: 'West', floor: null }, rules), [], 'west carries none')
assert.deepEqual(unitPremiums({ isCorner: false, facing: null, floor: 1 }, rules), [], 'below the floor-rise start')
const fr = unitPremiums({ isCorner: false, facing: null, floor: 7 }, rules)
assert.deepEqual(fr, [{ label: 'Floor rise (floor 7)', kind: 'per_area', amount: 150 }], 'floors 2..7 = 6 steps × ₹25')
assert.deepEqual(unitPremiums({ isCorner: true, facing: 'East', floor: 9 }, DEFAULT_PLC), [], 'defaults add nothing')
// Feeds the cost sheet as per-area charges: 200 sq yd × (₹300 corner) = ₹60,000.
const cs = F.costSheet({ area: 200, rate: 20000, charges: unitPremiums({ isCorner: true, facing: null, floor: null }, rules), gstPct: 0, stampDutyPct: 0, registrationPct: 0 })
assert.equal(cs.lines.find((l) => l.label === 'Corner PLC').amount, 60000)

// Settings: kept, validated, older rows without PLC read as the defaults.
const n = S.normaliseCalculators({ ...S.DEFAULT_CALCULATORS, plc: { cornerPerArea: '300', floorRiseFrom: 3 } })
assert.equal(n.value.plc.cornerPerArea, 300); assert.equal(n.value.plc.floorRiseFrom, 3); assert.deepEqual(n.errors, {})
assert.ok(S.normaliseCalculators({ ...S.DEFAULT_CALCULATORS, plc: { cornerPerArea: -5 } }).errors['plc.cornerPerArea'])
const { plc: _drop, ...older } = S.DEFAULT_CALCULATORS
assert.deepEqual(S.calculatorsFromStored({ ...older, gstPct: 5 }).plc, DEFAULT_PLC)

// The unit quote applies them, from the unit's own corner flag, facing and floor; the dialog lists them as toggles.
const route = read('app/api/inventory/[inventoryId]/quote/route.ts')
assert.match(route, /select\('[^']*floor_number, is_corner_plot, facing'\)/)
assert.match(route, /premiums: unitPremiums\(\{ isCorner: u\.is_corner_plot === true, facing: u\.facing \?\? null, floor: u\.floor_number \?\? null \}, c\.plc\)/)
const dialog = read('components/inventory/UnitQuoteDialog.tsx')
assert.match(dialog, /charges: \[\.\.\.\(data\.premiums \?\? \[\]\), \.\.\.s\.charges\]\.filter/)
assert.match(dialog, /\.\.\.\(data\.premiums \?\? \[\]\)\.map\(\(c\) => c\.label\)/, 'each PLC line can be switched off for this quote')
console.log('✓ plc: corner, facing and floor-rise premiums applied to unit quotes')
