// tests/plot-actions.test.mjs — Hold / Book and Quote straight from the team plot map.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

const map = read('components/plots/PlotMap.tsx')
assert.match(map, /dynamic\(\(\) => import\('@\/components\/plots\/PlotUnitActions'\)/, 'actions load lazily so the public map stays light')
assert.match(map, /mode === 'team' && actions && !sel\.unitId\.startsWith\('sample-'\) && <PlotUnitActions/, 'actions only in team mode, never for sample plots')
assert.doesNotMatch(map, /mode === 'public'[^\n]*PlotUnitActions/, 'never on the public map')

const actions = read('components/plots/PlotUnitActions.tsx')
assert.match(actions, /fetch\(`\/api\/inventory\/\$\{unitId\}`\)/, 'loads the unit through the authorised inventory route')
assert.match(actions, /<InventoryStatusDialog item=\{item\}/, 'reuses the status dialog (booking captures buyer + token)')
assert.match(actions, /<UnitQuoteDialog unitId=\{unitId\} orgId=\{item\.org_id\}/, 'quote uses the unit’s own organisation')

const page = read('app/(dashboard)/[orgSlug]/projects/[projectId]/map/page.tsx')
assert.match(page, /const canAct = \['owner', 'admin', 'manager', 'team_lead', 'sales_exec'\]\.includes\(role \?\? ''\)/, 'read-only members get no actions')
assert.match(page, /actions=\{canAct\}/)

const status = read('app/api/inventory/[inventoryId]/status/route.ts')
assert.match(status, /\['booked', 'sold', 'blocked'\]\.includes\(parsed\.data\.new_status\)\s*\?\s*\['owner', 'admin', 'manager'\]/, 'a bare status change to Booked needs a manager; a booking with a buyer goes through the lead-scoped /api/sales/bookings')
console.log('✓ plot-actions: team map Hold / Book and Quote')
