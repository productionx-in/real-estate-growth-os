// tests/db-integration/p72-lead-import-mixed-rows.test.mjs — regression for "null value in column created_at of
// relation leads_all violates not-null constraint" on CSV import: a batch where only some rows have a date (or an
// owner) must insert. Uses the same payload shape and insert options as app/api/leads/import/route.ts.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) { console.error('FATAL: Supabase env required.'); process.exit(1) }
const RUN = crypto.randomBytes(4).toString('hex')
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }

async function main() {
  if (!globalThis.WebSocket) globalThis.WebSocket = class UnusedRealtimeTransport {}
  const jiti = createJiti(import.meta.url, { alias: { '@': root } })
  const { createServiceClient } = await jiti.import(path.join(root, 'lib/supabase/server.ts'))
  const { parseAndValidateCsv } = await jiti.import(path.join(root, 'lib/csv/parser.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  console.log('P72 — LEAD IMPORT WITH MIXED ROWS')
  const org = (await c.query(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Import ${RUN}`, `p72-${RUN}`])).rows[0].id
  try {
    // A sheet like the one that failed in production: some rows dated, some not; phones as "(+91)-9xxxxxxxxx".
    const csv = ['name,phone,email,source,created_at',
      `Dated Buyer,(+91)-9381824837,dated-${RUN}@example.test,Csv Import,16/11/2026 02:05 PM`,
      `Undated Buyer,(+91)-7794911335,undated-${RUN}@example.test,Csv Import,`,
      `Another Buyer,(+91)-8074991684,,Facebook,`].join('\n')
    const parsed = parseAndValidateCsv(csv)
    assert.equal(parsed.validCount, 3)
    const rows = parsed.rows.map((r) => r.data)
    assert.ok(rows[0].created_at && !rows[1].created_at, 'fixture mixes dated and undated rows')
    const importedAt = new Date().toISOString()
    const shape = (l) => ({ org_id: org, project_id: null, name: l.name, phone: l.phone, email: l.email || null, source: l.source, priority: l.priority,
      budget_min: null, budget_max: null, notes: null, status: l.status, custom_fields: { imported_at: importedAt } })

    await test('the old payload shape (created_at only on dated rows) reproduces the production error', async () => {
      const { error } = await sdb.from('leads').insert(rows.map((l) => ({ ...shape(l), ...(l.created_at ? { created_at: l.created_at } : {}) }))).select('id')
      assert.match(error?.message ?? '', /null value in column "created_at"/)
    })

    await test('the fixed shape imports every row; undated rows get the import time, dated rows keep their date', async () => {
      const { data, error } = await sdb.from('leads')
        .insert(rows.map((l) => ({ ...shape(l), created_at: l.created_at ?? importedAt, assigned_to: null })), { defaultToNull: false })
        .select('id, name, created_at')
      assert.equal(error, null, error?.message)
      assert.equal(data.length, 3)
      const by = Object.fromEntries(data.map((d) => [d.name, d.created_at]))
      assert.equal(new Date(by['Dated Buyer']).toISOString(), '2026-11-16T14:05:00.000Z')
      assert.equal(new Date(by['Undated Buyer']).toISOString(), importedAt)
    })
  } finally {
    await c.query(`DELETE FROM public.leads_all WHERE org_id = $1`, [org]).catch(() => {})
    await c.query(`DELETE FROM public.organisations WHERE id = $1`, [org]).catch(() => {})
    await c.end()
  }
  console.log(`\nP72: ${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
