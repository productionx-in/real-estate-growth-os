// tests/db-integration/p73-smart-import.test.mjs — smart lead import against a real database (migration 20260129):
// signed-in users and visitors can neither read nor write saved column choices (server only); choices are kept per
// workspace and an unknown field is refused; leads cleaned by lib/import/smart.ts — budgets, BHK, locations, campaign,
// a mix of dated and undated rows — insert with the import route's payload shape.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
import { createClient } from '@supabase/supabase-js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL
if (!URL_ || !process.env.SUPABASE_SERVICE_ROLE_KEY) { console.error('FATAL: Supabase env required.'); process.exit(1) }
const RUN = crypto.randomBytes(4).toString('hex')
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }

async function main() {
  if (!globalThis.WebSocket) globalThis.WebSocket = class UnusedRealtimeTransport {}
  const jiti = createJiti(import.meta.url, { alias: { '@': root } })
  const { createServiceClient } = await jiti.import(path.join(root, 'lib/supabase/server.ts'))
  const S = await jiti.import(path.join(root, 'lib/import/smart.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  console.log('P73 — SMART LEAD IMPORT')
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const orgA = (await c.query(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Import A ${RUN}`, `p73a-${RUN}`])).rows[0].id
  const orgB = (await c.query(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Import B ${RUN}`, `p73b-${RUN}`])).rows[0].id
  try {
    await test('table is RLS-protected with no grants for visitors or signed-in users', async () => {
      const { rows } = await c.query(`SELECT relrowsecurity FROM pg_class WHERE oid = 'public.lead_import_columns'::regclass`)
      assert.equal(rows[0].relrowsecurity, true)
      for (const role of ['anon', 'authenticated']) {
        for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
          const r = await c.query(`SELECT has_table_privilege($1, 'public.lead_import_columns', $2) AS ok`, [role, priv])
          assert.equal(r.rows[0].ok, false, `${role} ${priv}`)
        }
      }
      if (anonKey) {
        const anon = createClient(URL_, anonKey, { auth: { persistSession: false } })
        const { data, error } = await anon.from('lead_import_columns').select('*').limit(1)
        assert.ok(error || (data ?? []).length === 0, 'anon reads nothing')
      }
    })

    await test('choices are kept per workspace, upserted by title, and one workspace never sees another’s', async () => {
      const up = (org, header, field) => sdb.from('lead_import_columns').upsert({ org_id: org, header_key: header, field }, { onConflict: 'org_id,header_key' })
      assert.equal((await up(orgA, 'disposition', 'status')).error, null)
      assert.equal((await up(orgA, 'disposition', 'notes')).error, null, 'same title updates in place')
      assert.equal((await up(orgB, 'disposition', 'ignore')).error, null)
      const { data } = await sdb.from('lead_import_columns').select('header_key, field').eq('org_id', orgA)
      assert.deepEqual(data, [{ header_key: 'disposition', field: 'notes' }])
      const { error } = await up(orgA, 'x', 'password')
      assert.match(error?.message ?? '', /check constraint/)
    })

    await test('cleaned leads (budgets, BHK, locations, campaign, mixed dates) insert with the route’s payload shape', async () => {
      const csv = `Customer Name,Mobile,Budget,BHK,Location,Campaign,Enquiry Date,Stage
Asha Rao,(+91)-98765 43210,50L–1.2Cr,"2BHK, 3BHK",Kokapet,Diwali Push,16/11/2026 2:05 PM,SV Done
Kiran Dev,09811122233,Above 1 Cr,,,,,Not interested`
      const [sheet] = S.readDelimitedText(csv)
      const rows = S.prepareRows(sheet, S.autoMatch(sheet))
      assert.ok(rows.every((r) => r.lead), JSON.stringify(rows.map((r) => r.errors)))
      const importedAt = new Date().toISOString()
      const payload = rows.map(({ lead: l }) => ({
        org_id: orgA, project_id: null, name: l.name, phone: l.phone, email: l.email || null, source: l.source, priority: l.priority,
        budget_min: l.budget_min ?? null, budget_max: l.budget_max ?? null, notes: l.notes || null, status: l.status,
        campaign_name: l.campaign_name ?? null, req_configurations: l.req_configurations ?? [], req_locations: l.req_locations ?? [],
        created_at: l.created_at ?? importedAt, assigned_to: null, custom_fields: { imported_at: importedAt },
      }))
      const { data, error } = await sdb.from('leads').insert(payload, { defaultToNull: false }).select('name, budget_min, budget_max, req_configurations, req_locations, campaign_name, status, created_at')
      assert.equal(error, null, error?.message)
      const a = data.find((d) => d.name === 'Asha Rao'), k = data.find((d) => d.name === 'Kiran Dev')
      assert.equal(Number(a.budget_min), 5_000_000); assert.equal(Number(a.budget_max), 12_000_000)
      assert.deepEqual(a.req_configurations, ['2BHK', '3BHK']); assert.deepEqual(a.req_locations, ['Kokapet']); assert.equal(a.campaign_name, 'Diwali Push')
      assert.equal(a.status, 'site_visited'); assert.equal(k.status, 'lost'); assert.equal(Number(k.budget_min), 10_000_000); assert.equal(k.budget_max, null)
      assert.deepEqual(k.req_configurations, []); assert.equal(new Date(k.created_at).toISOString(), importedAt)
    })
  } finally {
    await c.query(`DELETE FROM public.leads_all WHERE org_id = ANY($1)`, [[orgA, orgB]]).catch(() => {})
    await c.query(`DELETE FROM public.organisations WHERE id = ANY($1)`, [[orgA, orgB]]).catch(() => {})
    const left = await c.query(`SELECT count(*)::int AS n FROM public.lead_import_columns WHERE org_id = ANY($1)`, [[orgA, orgB]])
    assert.equal(left.rows[0].n, 0, 'choices are removed with the workspace')
    await c.end()
  }
  console.log(`\nP73: ${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
