#!/usr/bin/env node
// scripts/migrate-production.mjs — applies pending supabase/migrations to the production database during the Vercel
// production build, BEFORE `next build`. A failed migration fails the build, and Vercel keeps the previous deployment
// live, so new code never serves against an old schema (the 20260145 gap: code merged at 14:01, schema applied 14:30).
//
// Runs only when VERCEL_ENV=production (preview and local builds skip it). Needs MIGRATIONS_DATABASE_URL: a Postgres
// connection string for the production database (Supabase → Connect → Session pooler), set in Vercel as a Production-only,
// sensitive environment variable. The value is never printed.
//
// Ledger: supabase_migrations.schema_migrations, the table Supabase's own tools write. A file
// supabase/migrations/20260145_plot_map_measurements.sql is applied when a row named "plot_map_measurements" exists.
// Files up to LEDGER_BASELINE were applied before the ledger was kept and are never re-run.
//
// Without the connection string, the build fails only if the repository holds migrations newer than APPLIED_THROUGH (the
// last one confirmed in production by hand): otherwise that code would go live without its schema.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const LEDGER_BASELINE = '20260130' // files ≤ this were applied without ledger rows
export const APPLIED_THROUGH = '20260145' // verified in production 2026-12-10 (read-only check after apply)
const FILE = /^(\d{8})_([a-z0-9_]+)\.sql$/

/** Repository migrations in order: { version, name, file }. */
export function listMigrations(dir) {
  return fs.readdirSync(dir).map((f) => { const m = FILE.exec(f); return m ? { version: m[1], name: m[2], file: f } : null })
    .filter(Boolean).sort((a, b) => a.version.localeCompare(b.version))
}

/** Which files still need applying, given the names recorded in the ledger. */
export function pendingMigrations(files, appliedNames) {
  const applied = new Set(appliedNames)
  return files.filter((f) => f.version > LEDGER_BASELINE && !applied.has(f.name))
}

/** The SQL to run for one file, in one transaction with its ledger row. Refuses what cannot run in a transaction. */
export function wrapMigration(sql, name, version) {
  const code = sql.replace(/--.*$/gm, '')
  if (/\bCONCURRENTLY\b/i.test(code)) throw new Error(`${version}_${name}: uses CONCURRENTLY, which cannot run in a transaction. Apply it by hand, then redeploy.`)
  const body = sql.split('\n').filter((l) => !/^\s*(BEGIN|COMMIT)\s*;\s*$/i.test(l)).join('\n')
  return `BEGIN;\nSET LOCAL lock_timeout = '15s';\nSET LOCAL statement_timeout = '5min';\n${body}\n;\nINSERT INTO supabase_migrations.schema_migrations (version, name, statements, created_by)\nVALUES (to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISS'), $name$${name}$name$, ARRAY[$sql$${version}_${name}.sql (applied by the production build)$sql$], 'vercel-build');\nCOMMIT;`
}

/** What to do without a connection string: fail only when the repo has migrations newer than APPLIED_THROUGH. */
export function unconfiguredOutcome(files) {
  const newer = files.filter((f) => f.version > APPLIED_THROUGH)
  return newer.length
    ? { fail: true, message: `MIGRATIONS_DATABASE_URL is not set, and ${newer.length} migration(s) are newer than ${APPLIED_THROUGH} (${newer.map((f) => f.file).join(', ')}). Set it in Vercel (Production, sensitive) or apply them by hand and raise APPLIED_THROUGH.` }
    : { fail: false, message: `MIGRATIONS_DATABASE_URL is not set; nothing newer than ${APPLIED_THROUGH} to apply.` }
}

/** Apply what is pending in `dir` over an open pg client. Returns the files applied. */
export async function applyPending(client, dir, { pause = 1100, log = console.log } = {}) {
  const files = listMigrations(dir)
  // One build at a time: a second production build waits here rather than applying the same file twice.
  await client.query(`SELECT pg_advisory_lock(hashtext('re-production-migrations'))`)
  try {
    const { rows } = await client.query('SELECT name FROM supabase_migrations.schema_migrations')
    const pending = pendingMigrations(files, rows.map((r) => r.name))
    if (!pending.length) { log(`[migrate] production is up to date (${files.length} files).`); return [] }
    for (const [i, f] of pending.entries()) {
      if (i) await new Promise((r) => setTimeout(r, pause)) // ledger versions are per-second timestamps: keep them unique
      const sql = fs.readFileSync(path.join(dir, f.file), 'utf8')
      const started = Date.now()
      log(`[migrate] applying ${f.file} …`)
      try { await client.query(wrapMigration(sql, f.name, f.version)) } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw new Error(`${f.file}: ${e.message}`) }
      log(`[migrate] applied ${f.file} in ${Date.now() - started} ms`)
    }
    return pending
  } finally {
    await client.query(`SELECT pg_advisory_unlock(hashtext('re-production-migrations'))`).catch(() => {})
  }
}

const isLocal = (url) => { try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(url).hostname) } catch { return false } }

async function main() {
  if (process.env.VERCEL_ENV !== 'production') { console.log('[migrate] not a production build; skipped.'); return }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const dir = path.join(root, 'supabase/migrations')
  const url = process.env.MIGRATIONS_DATABASE_URL
  if (!url) {
    const o = unconfiguredOutcome(listMigrations(dir))
    if (o.fail) { console.error(`[migrate] ${o.message}`); process.exit(1) }
    console.warn(`[migrate] ${o.message}`); return
  }
  const pg = await import('pg')
  const client = new (pg.default || pg).Client({ connectionString: url, ssl: isLocal(url) ? false : { rejectUnauthorized: false }, application_name: 're-migrate-build' })
  await client.connect()
  try { await applyPending(client, dir) } finally { await client.end() }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(`[migrate] failed: ${e.message}`); process.exit(1) })
}
