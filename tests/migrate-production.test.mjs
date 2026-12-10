// The production build applies pending migrations before `next build` (scripts/migrate-production.mjs), so new code
// never goes live without its schema. Pure parts tested here; the real database path runs in the Vercel build.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const M = await import(path.join(root, 'scripts/migrate-production.mjs'))
const files = M.listMigrations(path.join(root, 'supabase/migrations'))

test('the build runs migrations first, and only production builds touch the database', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  assert.match(pkg.scripts.build, /^node scripts\/migrate-production\.mjs && /)
  assert.ok(pkg.devDependencies.pg || pkg.dependencies.pg, 'pg driver installed for the build')
  const src = fs.readFileSync(path.join(root, 'scripts/migrate-production.mjs'), 'utf8')
  assert.match(src, /if \(process\.env\.VERCEL_ENV !== 'production'\)[^\n]*return/)
  assert.match(src, /pg_advisory_lock/)
  assert.doesNotMatch(src, /console\.(log|warn|error)\([^)]*\burl\b/, 'the connection string is never printed')
})

test('every migration file is named NNNNNNNN_name.sql with a unique name, in order', () => {
  const all = fs.readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql'))
  assert.equal(files.length, all.length, `unparseable: ${all.filter((f) => !files.some((x) => x.file === f))}`)
  assert.equal(new Set(files.map((f) => f.name)).size, files.length, 'names are the ledger key: they must be unique')
  assert.equal(new Set(files.map((f) => f.version)).size, files.length)
})

test('pending = after the baseline and not in the ledger (production names as of 2026-12-10)', () => {
  const prod = ['security_definer_lockdown', 'billing_plan_requests', 'inventory_unit_delete', 'project_lifecycle', 'reinstall_schedules', 'plot_map_setup_requests',
    'plot_map_unify', 'plot_map_studio', 'plot_map_delete_cascade', 'plot_map_tower_floor_plans', 'speed_org_indexes', 'virtual_sales_gallery', 'unit_type_visuals', 'gallery_tour', 'plot_map_measurements']
  const known = files.filter((f) => f.version <= M.APPLIED_THROUGH)
  assert.deepEqual(M.pendingMigrations(known, prod), [], 'nothing up to APPLIED_THROUGH is re-run')
  const next = { version: '20260146', name: 'next_thing', file: '20260146_next_thing.sql' }
  assert.deepEqual(M.pendingMigrations([...known, next], prod), [next])
  assert.deepEqual(M.pendingMigrations([...known, next], prod.filter((n) => n !== 'gallery_tour')).map((f) => f.name), ['gallery_tour', 'next_thing'])
})

test('each file runs in one transaction with its ledger row; CONCURRENTLY is refused', () => {
  const w = M.wrapMigration("BEGIN;\nCREATE TABLE x (id int);\nCOMMIT;\n", 'x_table', '20260146')
  assert.equal(w.match(/^BEGIN;$/gm).length, 1); assert.equal(w.match(/^COMMIT;$/gm).length, 1)
  assert.ok(w.indexOf('CREATE TABLE x') < w.indexOf('INSERT INTO supabase_migrations.schema_migrations'))
  assert.match(w, /\$name\$x_table\$name\$/)
  assert.throws(() => M.wrapMigration('CREATE INDEX CONCURRENTLY i ON t (a);', 'idx', '20260146'), /CONCURRENTLY/)
  assert.doesNotThrow(() => M.wrapMigration('-- build it CONCURRENTLY by hand\nSELECT 1;', 'c', '20260146'), 'comments do not count')
  for (const f of files.filter((x) => x.version > M.LEDGER_BASELINE)) M.wrapMigration(fs.readFileSync(path.join(root, 'supabase/migrations', f.file), 'utf8'), f.name, f.version)
})

test('without a connection string, the build fails only when the repo has unconfirmed migrations', () => {
  const known = files.filter((f) => f.version <= M.APPLIED_THROUGH)
  assert.equal(M.unconfiguredOutcome(known).fail, false)
  const o = M.unconfiguredOutcome([...known, { version: '20260146', name: 'n', file: '20260146_n.sql' }])
  assert.equal(o.fail, true); assert.match(o.message, /20260146_n\.sql/); assert.doesNotMatch(o.message, /postgres(ql)?:\/\//)
})
