// tests/module-visibility.test.mjs — Settings → Modules (#53, lib/settings/visibility.ts, 20260119): owners and admins
// hide modules from their team's app. It must stay a display preference: plan entitlements win, permissions and APIs
// are untouched, modules other shown modules rely on can't be hidden, and it is saved only by owners/admins, audited.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const V = await jiti.import(path.join(root, 'lib/settings/visibility.ts'))
const W = await jiti.import(path.join(root, 'lib/settings/workspace.ts'))

// The hideable list is exactly the plan's module list (nothing else, e.g. leads, team, settings, billing, help).
const entSrc = read('lib/auth/entitlements.ts')
const planKeys = [...entSrc.slice(entSrc.indexOf('export const MODULES'), entSrc.indexOf('} as const')).matchAll(/^\s+(\w+):/gm)].map((m) => m[1])
assert.deepEqual([...V.HIDEABLE].sort(), [...planKeys].sort(), 'every plan module is hideable, and only those')
for (const k of ['leads', 'team', 'settings', 'billing', 'help', 'home', 'today']) assert.ok(!V.HIDEABLE.includes(k), `${k} can never be hidden`)

// Normalising: unknown keys dropped, repeats removed, fixed order, never throws.
assert.deepEqual(V.normaliseVisibility({ hidden: ['analytics', 'leads', 'analytics', 'campaigns', 42, 'billing'] }), { hidden: ['campaigns', 'analytics'] })
assert.deepEqual(V.normaliseVisibility(null), { hidden: [] })
assert.deepEqual(V.normaliseVisibility({ hidden: 'campaigns' }), { hidden: [] })
assert.deepEqual(W.normaliseSection('modules', { hidden: ['campaigns', 'nope'] }).value, { hidden: ['campaigns'] })
assert.deepEqual(W.DEFAULT_SETTINGS.modules, { hidden: [] }, 'nothing hidden until someone chooses')
assert.deepEqual(W.settingsFromRow({ modules: { hidden: ['whatsapp'] } }).modules, { hidden: ['whatsapp'] })
assert.deepEqual(W.settingsFromRow(null).modules, { hidden: [] })

// Dependencies: a shown module keeps what it uses shown; a plan-off dependent doesn't block.
const all = Object.fromEntries(V.HIDEABLE.map((k) => [k, true]))
assert.equal(V.visibilityProblem({ hidden: ['campaigns', 'analytics'] }, all), null)
assert.match(V.visibilityProblem({ hidden: ['inventory'] }, all), /Sales pipeline uses Inventory/)
assert.match(V.visibilityProblem({ hidden: ['projects'] }, all), /Inventory uses Projects/)
assert.match(V.visibilityProblem({ hidden: ['sales'] }, all), /Channel partners uses Sales pipeline/)
assert.equal(V.visibilityProblem({ hidden: ['partners', 'sales', 'inventory', 'projects'] }, all), null, 'hiding the whole chain is fine')
assert.equal(V.visibilityProblem({ hidden: ['inventory'] }, { ...all, sales: false, partners: false }), null, 'sales not in the plan: inventory may be hidden')
assert.deepEqual(V.dependentsOf('inventory'), ['sales'])

// Plan wins: a plan-off module is reported by the plan, not as "hidden by the workspace".
assert.deepEqual(V.hiddenByWorkspace({ hidden: ['campaigns', 'analytics'] }, { ...all, analytics: false }), ['campaigns'])

// Saved only by owners/admins, through the audited settings route, with the dependency rule checked against the plan.
const route = read('app/api/settings/workspace/route.ts')
assert.match(route, /'calculators', 'modules'\]\)/)
assert.match(route, /authorizeOrgAccess\(orgId, \['owner', 'admin'\]\)/)
assert.match(route, /if \(section === 'modules'\) \{\s*const problem = visibilityProblem\(value as ModuleVisibility, await getModules\(orgId\)\)/)
assert.ok(route.indexOf("visibilityProblem(") < route.indexOf('saveWorkspaceSection('), 'checked before saving')
assert.match(route, /auditMember\(request, access\.context, orgId, `settings\.\$\{section\}_saved`/)

// Display only: entitlements and every API route are untouched (leads keep flowing, permissions unchanged).
assert.doesNotMatch(entSrc, /visibility/, 'requireModule/getModules know nothing of visibility')
const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])
const apiUsers = walk('app/api').filter((f) => /lib\/settings\/visibility/.test(read(f)))
assert.deepEqual(apiUsers, [path.join('app/api/settings/workspace/route.ts')], 'no API route is blocked by visibility')
assert.doesNotMatch(read('lib/auth/permissions.ts'), /settings\/visibility/)

// The app: hidden modules leave navigation (sidebar, bottom bar, palette share navDisabled) and get their own screen.
const layout = read('app/(dashboard)/[orgSlug]/layout.tsx')
assert.match(layout, /const hiddenModules = hiddenByWorkspace\(visibility, modules\)/)
assert.match(layout, /const navDisabled = \[\.\.\.disabledModules, \.\.\.hiddenModules,/)
for (const c of ['<Sidebar', '<BottomNav', '<CommandPalette']) assert.ok(layout.slice(layout.indexOf(c)).slice(0, 400).includes('disabledModules={navDisabled}'), `${c} uses navDisabled`)
assert.match(layout, /<ModuleGate disabled=\{disabledModules\} hidden=\{hiddenModules\} canShow=\{workspace\.isAdmin\}/)
const gate = read('components/layout/ModuleGate.tsx')
assert.match(gate, /if \(mod && !disabled\.includes\(mod\) && hidden\.includes\(mod\)\)/, 'plan-off keeps the plan screen; hidden gets its own')
assert.match(gate, /settings\/modules/)

// The settings page is for owners/admins; the read survives the column not existing yet (deploy before migration).
assert.match(read('app/(dashboard)/[orgSlug]/settings/modules/page.tsx'), /if \(!isAdmin\) redirect/)
assert.match(read('lib/settings/catalog.ts'), /key: 'modules', label: 'Modules',[^\n]*audience: 'admins'/)
const dal = read('lib/dal/workspace-settings.ts')
assert.match(dal, /\['42703', 'PGRST204'\]\.includes\(error\.code\)\) \(\{ data, error \} = await table\(\)\.select\(base\)/)

// Migration: one column on org_settings, no grant or policy changes.
const mig = read('supabase/migrations/20260119_module_visibility.sql')
assert.match(mig, /ADD COLUMN IF NOT EXISTS modules JSONB NOT NULL DEFAULT '\{\}'::jsonb/)
assert.doesNotMatch(mig.replace(/--[^\n]*/g, ''), /GRANT|POLICY|DISABLE ROW LEVEL/i)
console.log('✓ module-visibility: preference only; plan, permissions and APIs untouched; dependencies kept; admins only')
