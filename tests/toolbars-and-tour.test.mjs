// tests/toolbars-and-tour.test.mjs — revision brief P0.4: one pill system for lead filters, a project inventory
// toolbar that stays on one line, charge names that stay readable, and tour screenshots that never flash blank.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

const bar = read('components/leads/LeadFilterBar.tsx')
assert.doesNotMatch(bar, /<Select\b/, 'no native selects mixed in')
assert.equal((bar.match(/<MultiFilterPill /g) ?? []).length, 3, 'Status, Source, Priority')
assert.match(bar, /<SingleFilterPill label=\{label\}/, 'project, tag, assignee, time, needs-attention use the same pill')
const pill = read('components/ui/filter-pill.tsx')
assert.match(pill, /export function MultiFilterPill/); assert.match(pill, /export function SingleFilterPill/)
assert.match(pill, /rounded-full border/)

const inv = read('components/inventory/InventoryViewManager.tsx')
assert.match(inv, /lg:flex-row lg:items-center/, 'one row on wide screens')
assert.match(inv, /className="w-auto min-w-\[9\.5rem\] shrink-0"/, 'category filter keeps its own width')
assert.match(inv, /className="w-auto min-w-\[7\.5rem\] shrink-0"/, 'BHK filter keeps its own width')

const calc = read('components/calculators/Calculators.tsx')
assert.match(calc, /<fieldset className="@container space-y-2">/, 'charges laid out by the form width')
assert.match(calc, /@xl:grid-cols-\[minmax\(11rem,1fr\)/, 'charge names get at least 11rem side by side')

const tour = read('components/marketing/ProductTour.tsx')
assert.match(tour, /!loaded\[step\.image!\] && <div aria-hidden className="absolute inset-0 animate-pulse/, 'placeholder until loaded')
assert.match(tour, /\{loaded\[step\.image!\] && step\.hotspots/, 'hotspots only once the screenshot is there')
assert.match(tour, /new window\.Image\(\)/, 'neighbouring steps preloaded')
console.log('✓ toolbars-and-tour: filter pills, inventory toolbar, charge labels, tour loading')
