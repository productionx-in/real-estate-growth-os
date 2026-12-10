// tests/db-integration/p89-migrate-on-deploy.test.mjs — the production build's migration step (scripts/migrate-production.mjs)
// against a real database: a pending file is applied with its ledger row; a second run does nothing; a failing file
// rolls back completely (no partial schema, no ledger row) and stops the build; files already recorded are never re-run.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const RUN = crypto.randomBytes(4).toString('hex')
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }

async function main() {
  const M = await import(path.join(root, 'scripts/migrate-production.mjs'))
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (s, p) => (await c.query(s, p)).rows[0]
  const quiet = { pause: 1100, log: () => {} }
  console.log('P89 — MIGRATIONS APPLIED BY THE PRODUCTION BUILD')
  // The real folder plus test files, in a temporary copy.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-'))
  for (const f of fs.readdirSync(path.join(root, 'supabase/migrations'))) fs.copyFileSync(path.join(root, 'supabase/migrations', f), path.join(dir, f))
  const okName = `p89_ok_${RUN}`, badName = `p89_bad_${RUN}`
  const table = `public.p89_${RUN}`
  try {
    await test('the real migrations are all recorded locally: nothing to apply', async () => {
      const applied = await M.applyPending(c, path.join(root, 'supabase/migrations'), quiet)
      assert.deepEqual(applied, [])
    })

    await test('a new file is applied with its ledger row; running again does nothing', async () => {
      fs.writeFileSync(path.join(dir, `29990101_${okName}.sql`), `BEGIN;\nCREATE TABLE ${table} (id int PRIMARY KEY);\nCOMMIT;\n`)
      const applied = await M.applyPending(c, dir, quiet)
      assert.deepEqual(applied.map((f) => f.name), [okName])
      assert.ok(await one(`SELECT to_regclass($1) t`, [table]).then((r) => r.t))
      const row = await one('SELECT version, statements FROM supabase_migrations.schema_migrations WHERE name = $1', [okName])
      assert.match(row.statements[0], /applied by the production build/); assert.match(row.version, /^\d{14}$/)
      assert.deepEqual(await M.applyPending(c, dir, quiet), [])
    })

    await test('a failing file rolls back completely and stops: no half schema, no ledger row', async () => {
      fs.writeFileSync(path.join(dir, `29990102_${badName}.sql`), `CREATE TABLE ${table}_half (id int);\nSELECT * FROM no_such_table_${RUN};\n`)
      await assert.rejects(M.applyPending(c, dir, quiet), new RegExp(`29990102_${badName}\\.sql`))
      assert.equal((await one(`SELECT to_regclass($1) t`, [`${table}_half`])).t, null)
      assert.equal(await one('SELECT 1 x FROM supabase_migrations.schema_migrations WHERE name = $1', [badName]), undefined)
      // The connection is still usable afterwards (the advisory lock was released).
      assert.equal((await one(`SELECT pg_try_advisory_lock(hashtext('re-production-migrations')) l`)).l, true)
      await c.query(`SELECT pg_advisory_unlock(hashtext('re-production-migrations'))`)
    })
  } finally {
    await c.query(`DROP TABLE IF EXISTS ${table}, ${table}_half`).catch(() => {})
    await c.query('DELETE FROM supabase_migrations.schema_migrations WHERE name = ANY($1)', [[okName, badName]]).catch(() => {})
    fs.rmSync(dir, { recursive: true, force: true })
    await c.end()
  }
  console.log(`\nP89: ${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
