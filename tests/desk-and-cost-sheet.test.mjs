// tests/desk-and-cost-sheet.test.mjs — revision brief P1.6: the calling desk shows the buyer's last notes and the units
// they asked about, and offers quick callback times; the cost sheet loads a live unit and saves the quote on the lead.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

const brief = read('app/api/leads/[leadId]/brief/route.ts')
assert.match(brief, /const auth = await authorizeLeadAccess\(leadId\)\s*\n\s*if \(!auth\.success\) return auth\.response/, 'lead scope applies')
assert.match(brief, /\.order\('created_at', \{ ascending: false \}\)\.limit\(3\)/, 'the last three notes')
assert.match(brief, /from\('lead_unit_links'\)[^\n]*\.eq\('org_id', orgId\)\.eq\('lead_id', leadId\)/, 'units inside the lead’s workspace')

const desk = read('components/today/CallingDesk.tsx')
assert.match(desk, /fetch\(`\/api\/leads\/\$\{sel\.id\}\/brief`\)/)
assert.match(desk, /\{ label: 'In 2 hours'/); assert.match(desk, /\{ label: 'Tomorrow 10 AM'/); assert.match(desk, /type="datetime-local"/)
assert.match(desk, /if \(at && !inFuture\(at\)\) \{ setError\('Pick a time in the future\.'\)/)
assert.match(desk, /followUpAt: at \? at\.toISOString\(\) : followUpAt\(p\)/)

const loader = read('components/calculators/UnitCostLoader.tsx')
assert.match(loader, /fetch\(`\/api\/inventory\?projectId=\$\{id\}&pageSize=500`\)/, 'units through the authorised inventory API')
assert.match(loader, /fetch\(`\/api\/inventory\/\$\{id\}\/quote`\)/, 'area, rate, PLC and taxes from the unit quote')
assert.match(loader, /charges: \[\.\.\.\(q\.premiums \?\? \[\]\), \.\.\.q\.settings\.charges/)
assert.match(loader, /fetch\(`\/api\/leads\/\$\{buyer\.id\}\/quote`, \{ method: 'POST'/, 'the quote is saved on the lead before WhatsApp opens')
const calc = read('components/calculators/Calculators.tsx')
assert.match(calc, /\{workspace && <UnitCostLoader /); assert.match(calc, /\{workspace && loaded && \(\s*<SendToBuyer/)
const page = read('app/(dashboard)/[orgSlug]/calculators/page.tsx')
assert.match(page, /workspace=\{modules\.inventory && \(projects \?\? \[\]\)\.length \?/)
console.log('✓ desk-and-cost-sheet: notes on the desk, quick callbacks, live-unit cost sheet saved to the lead')
