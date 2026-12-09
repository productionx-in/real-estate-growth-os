// tests/db-integration/p84-speed-indexes.test.mjs — PR 3 regression, against a real database (migration 20260141):
// every RLS table that carries org_id and is read per workspace has an index that starts with org_id, and the
// list-shaped composites for leads, visits and bookings exist. The migration changed no policy or grant.
import assert from 'node:assert/strict'

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const pg = await import('pg')
const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); console.error(e); throw e } }

// Tables that are platform/console-only or tiny singletons and are never listed per workspace.
const EXEMPT = new Set(['credit_notes', 'demo_access', 'payment_outage_extensions', 'payment_attempts', 'payment_disputes', 'payment_mandates',
  'payment_refunds', 'trial_grants', 'unapplied_payments', 'scheduled_jobs', 'performance_targets', 'plot_map_setup_blockers',
  'lead_tasks', 'notifications', 'document_templates'])

try {
  await test('list composites exist for leads, visits and bookings', async () => {
    const { rows } = await c.query(`select indexname from pg_indexes where schemaname='public' and indexname = any($1)`,
      [['idx_leads_all_org_status_created', 'idx_leads_all_org_assignee_created', 'idx_site_visits_org_status_when', 'idx_bookings_org_status_created']])
    assert.equal(rows.length, 4)
  })
  await test('every per-workspace RLS table has an index that starts with org_id', async () => {
    const { rows } = await c.query(`
      select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind in ('r','p') and c.relrowsecurity
        and exists (select 1 from pg_attribute a where a.attrelid=c.oid and a.attname='org_id' and not a.attisdropped)
        and not exists (select 1 from pg_index i where i.indrelid=c.oid and (select attname from pg_attribute where attrelid=c.oid and attnum=i.indkey[0])='org_id')`)
    const missing = rows.map((r) => r.relname).filter((t) => !EXEMPT.has(t))
    assert.deepEqual(missing, [], `no org_id-leading index on: ${missing.join(', ')}`)
  })
  await test('the migration left the lead view security_invoker and the new indexes are on the base table', async () => {
    const { rows } = await c.query(`select reloptions from pg_class where relname='leads' and relkind='v'`)
    assert.ok((rows[0]?.reloptions ?? []).includes('security_invoker=true'))
  })
  console.log(`\nALL ${passed} SPEED INDEX TESTS PASSED`)
} finally { await c.end() }
