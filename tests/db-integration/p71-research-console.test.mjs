// tests/db-integration/p71-research-console.test.mjs — migration 20260128 and lib/dal/research.ts against the local
// Supabase stack. Research rows appear only while the workspace owner has opted in AND Production X has recorded the
// signed agreement (never one side alone, never demo workspaces); withdrawing removes them at once; rare corridors
// become "Other"; no personal data exists in the view; anon / authenticated reach none of it; workspace admins cannot
// flip the consent columns directly; staff need a grant to view and another to export; everything is audited.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) { console.error('FATAL: Supabase env required (see `supabase status -o env`).'); process.exit(1) }
const RUN = crypto.randomBytes(4).toString('hex')
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }

async function main() {
  if (!globalThis.WebSocket) globalThis.WebSocket = class UnusedRealtimeTransport {}
  const jiti = createJiti(import.meta.url, { alias: { '@': root } })
  const research = await jiti.import(path.join(root, 'lib/dal/research.ts'))
  const schema = await jiti.import(path.join(root, 'lib/research/schema.ts'))
  const { createServiceClient } = await jiti.import(path.join(root, 'lib/supabase/server.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const q = async (s, p) => (await c.query(s, p)).rows
  const one = async (s, p) => (await q(s, p))[0]
  const asRole = async (role, sql, params, claims) => {
    await c.query('BEGIN')
    try {
      if (claims) await c.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)])
      await c.query(`SET LOCAL ROLE ${role}`)
      return (await c.query(sql, params)).rows
    } finally { await c.query('ROLLBACK') }
  }
  const mkUser = async (n) => {
    const id = crypto.randomUUID()
    await c.query(`INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
      VALUES ($1,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',$2,'x',now(),now(),now(),'{}',$3)`, [id, `${n.toLowerCase().replace(/\s+/g, '.')}-${RUN}@p71.test`, JSON.stringify({ full_name: n })])
    const pid = (await one('SELECT id FROM public.profiles WHERE auth_user_id=$1', [id])).id
    return { uid: id, pid }
  }
  const rowsFor = async (org) => q(`SELECT * FROM public.research_leads WHERE org_id = $1`, [org])

  console.log('P71 — RESEARCH CONSOLE (20260128)')
  const orgs = []
  const users = []
  // A demo workspace can only exist on a database marked local/staging; mark it for this test and restore after.
  const marked = (await q('SELECT 1 FROM public.deployment_environment')).length > 0
  if (!marked) await c.query(`INSERT INTO public.deployment_environment (kind, project_ref, note) VALUES ('local','local','p71')`)
  try {
    const owner = await mkUser('Owner Person'); users.push(owner.uid)
    const admin = await mkUser('Admin Person'); users.push(admin.uid)
    const boss = await mkUser('Platform Owner'); users.push(boss.uid)
    const analyst = await mkUser('Sales Manager'); users.push(analyst.uid)
    await c.query(`INSERT INTO public.platform_users (user_id, role) VALUES ($1,'super_admin'), ($2,'sales_manager')`, [boss.uid, analyst.uid])

    const mkOrg = async (name, type, demo = false) => {
      const id = (await one(`INSERT INTO public.organisations (name, slug, type, is_demo) VALUES ($1,$2,$3,$4) RETURNING id`, [`${name} ${RUN}`, `p71-${name.toLowerCase()}-${RUN}`, type, demo])).id
      orgs.push(id); return id
    }
    const A = await mkOrg('Skyline', 'developer')
    const B = await mkOrg('Agency', 'channel_partner')
    const D = await mkOrg('Demo', 'developer', true)
    await c.query(`INSERT INTO public.org_members (org_id, profile_id, role, status) VALUES ($1,$2,'owner','active'), ($1,$3,'admin','active')`, [A, owner.pid, admin.pid])

    // A: 6 leads in Kokapet, 2 in Tellapur (rare → Other); one deleted and one duplicate (both left out).
    const lead = (org, i, loc, extra = '') => c.query(`INSERT INTO public.leads_all (org_id, name, phone, email, notes, source, req_locations, req_categories, req_configurations, budget_min, budget_max, req_facing, received_at, first_action_at${extra ? ', ' + extra.split('=')[0] : ''})
      VALUES ($1, $2, $3, $4, 'private note p71', 'meta_ads', ARRAY[$5]::text[], ARRAY['plotted_developments']::text[], ARRAY['3BHK']::text[], 9000000, 11000000, ARRAY['East']::text[], now() - interval '2 days', now() - interval '2 days' + interval '3 minutes'${extra ? ', ' + extra.split('=')[1] : ''})`,
      [org, `Buyer ${i} ${RUN}`, `+9198${String(10000000 + i).slice(0, 8)}`, `buyer${i}-${RUN}@mail.test`, loc])
    for (let i = 0; i < 6; i++) await lead(A, i, 'kokapet')
    for (let i = 6; i < 8; i++) await lead(A, i, 'Tellapur')
    await lead(A, 8, 'kokapet', 'deleted_at=now()')
    await lead(A, 9, 'kokapet', 'is_duplicate=true')
    for (let i = 10; i < 13; i++) await lead(B, i, 'Gachibowli')
    for (let i = 13; i < 19; i++) await lead(D, i, 'Kokapet')
    // Demo org has both sides set; it must still never appear.
    await c.query(`SELECT public.set_research_owner_consent($1, true, NULL, NULL, 'p71')`, [D])
    await c.query(`SELECT public.set_research_agreement($1, 'DEMO-AGR', $2, 'super_admin', 'p71')`, [D, boss.uid])

    await test('no consent on either side: the workspace never appears', async () => {
      assert.equal((await rowsFor(A)).length, 0); assert.equal((await rowsFor(B)).length, 0)
    })

    await test('owner consent alone is not enough', async () => {
      await c.query(`SELECT public.set_research_owner_consent($1, true, $2, $3, 'Owner Person')`, [A, owner.uid, owner.pid])
      assert.equal((await rowsFor(A)).length, 0)
      await c.query(`SELECT public.set_research_owner_consent($1, false, $2, $3, 'Owner Person')`, [A, owner.uid, owner.pid])
    })

    await test('a recorded agreement alone is not enough', async () => {
      await c.query(`SELECT public.set_research_agreement($1, 'AGR-2026-001', $2, 'super_admin', 'Platform Owner')`, [A, boss.uid])
      assert.equal((await rowsFor(A)).length, 0)
    })

    await test('both sides: rows appear (deleted and duplicate leads left out); demo workspaces never', async () => {
      await c.query(`SELECT public.set_research_owner_consent($1, true, $2, $3, 'Owner Person')`, [A, owner.uid, owner.pid])
      const rows = await rowsFor(A)
      assert.equal(rows.length, 8)
      assert.equal((await rowsFor(D)).length, 0, 'demo workspace')
      assert.equal((await rowsFor(B)).length, 0, 'B never opted in')
      const r = rows[0]
      assert.equal(r.client_type, 'developer'); assert.equal(r.lead_source, 'meta_ads'); assert.equal(r.property_type, 'plot')
      assert.equal(r.configuration, '3BHK'); assert.equal(r.budget_band, '1cr_2cr'); assert.equal(r.facing, 'East')
      assert.equal(r.response_band, 'under_5m'); assert.equal(r.site_visit, 'none'); assert.equal(r.stage, 'new')
    })

    await test('a corridor with fewer than 5 leads in the workspace shows as "Other"', async () => {
      const counts = Object.fromEntries((await q(`SELECT corridor, count(*)::int n FROM public.research_leads WHERE org_id=$1 GROUP BY 1`, [A])).map((x) => [x.corridor, x.n]))
      assert.deepEqual(counts, { Kokapet: 6, Other: 2 })
    })

    await test('no personal data: the view has only the approved columns, and no value carries a name, phone, e-mail or note', async () => {
      const cols = (await q(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='research_leads' ORDER BY ordinal_position`)).map((x) => x.column_name)
      assert.deepEqual(cols.filter((x) => x !== 'org_id' && x !== 'response_rank').sort(), [...schema.RESEARCH_COLUMNS].sort())
      assert.ok(cols.every((x) => !schema.PERSONAL_DATA.test(x)), cols.join())
      const ids = (await q(`SELECT id FROM public.leads_all WHERE org_id=$1`, [A])).map((x) => x.id)
      const text = JSON.stringify(await rowsFor(A))
      assert.ok(!/Buyer \d|@mail\.test|\+9198|private note/.test(text), 'no PII values')
      for (const id of ids) assert.ok(!text.includes(id), 'no lead id')
      const md5only = (await q(`SELECT md5(id::text) h FROM public.leads_all WHERE org_id=$1`, [A])).map((x) => x.h)
      assert.ok(md5only.every((h) => !text.includes(h)), 'research id is salted')
    })

    await test('anon and authenticated reach none of it: views, tables, salt and functions', async () => {
      for (const role of ['anon', 'authenticated']) {
        for (const rel of ['research_leads', 'platform_client_directory', 'platform_staff_capabilities', 'research_salt']) {
          await assert.rejects(asRole(role, `SELECT * FROM public.${rel} LIMIT 1`), /permission denied/, `${role} ${rel}`)
        }
        await assert.rejects(asRole(role, `SELECT public.set_research_owner_consent($1, true, NULL, NULL, 'x')`, [B]), /permission denied/)
        await assert.rejects(asRole(role, `SELECT public.set_research_agreement($1, 'HACK', NULL, 'super_admin', 'x')`, [B]), /permission denied/)
      }
      await assert.rejects(asRole('service_role', `SELECT * FROM public.research_salt`), /permission denied/, 'salt is not readable even by the server')
    })

    await test('a workspace admin cannot flip the consent columns directly (other edits still work)', async () => {
      const claims = { sub: admin.uid, role: 'authenticated' }
      await assert.rejects(asRole('authenticated', `UPDATE public.organisations SET research_opt_in = false WHERE id = $1`, [A], claims), /research consent can only be changed through RE/)
      await assert.rejects(asRole('authenticated', `UPDATE public.organisations SET research_agreement_ref = 'FAKE-123' WHERE id = $1`, [A], claims), /research consent can only be changed through RE/)
      const ok = await asRole('authenticated', `UPDATE public.organisations SET name = name WHERE id = $1 RETURNING id`, [A], claims)
      assert.equal(ok.length, 1, 'an ordinary edit is untouched by the guard')
    })

    await test('the client directory lists customers with research status; demo workspaces are left out', async () => {
      const dir = await q(`SELECT org_id, client_type, owner_email, research_active FROM public.platform_client_directory WHERE org_id = ANY($1)`, [[A, B, D]])
      const byId = Object.fromEntries(dir.map((x) => [x.org_id, x]))
      assert.ok(!byId[D], 'demo left out')
      assert.equal(byId[A].research_active, true); assert.equal(byId[B].research_active, false)
      assert.equal(byId[B].client_type, 'agency'); assert.match(byId[A].owner_email, /owner\.person/)
    })

    const sm = { userId: analyst.uid, role: 'sales_manager' }
    const po = { userId: boss.uid, role: 'super_admin' }
    await test('staff without a grant are refused (list and export); the Platform Owner is not', async () => {
      assert.deepEqual(await research.researchAccess(sdb, sm), { view: false, export: false })
      assert.equal((await research.listResearchLeads(sdb, sm, {})).status, 403)
      assert.equal((await research.exportResearchLeads(sdb, sm, {})).status, 403)
      assert.equal((await research.listClients(sdb, sm, {})).status, 403)
      assert.equal((await research.setGrant(sdb, sm, analyst.uid, 'researchDataView', true)).status, 403, 'cannot grant themselves')
      const r = await research.listResearchLeads(sdb, po, { org: A })
      assert.ok(r.success); assert.equal(r.data.total, 8)
    })

    await test('a view grant allows viewing but not exporting; an export grant allows exporting, which is audited', async () => {
      assert.ok((await research.setGrant(sdb, po, analyst.uid, 'researchDataView', true)).success)
      assert.deepEqual(await research.researchAccess(sdb, sm), { view: true, export: false })
      const list = await research.listResearchLeads(sdb, sm, { org: A, corridor: 'kokapet' })
      assert.ok(list.success); assert.equal(list.data.total, 6)
      assert.equal((await research.exportResearchLeads(sdb, sm, { org: A })).status, 403)
      assert.ok((await research.setGrant(sdb, po, analyst.uid, 'researchDataExport', true)).success)
      const exp = await research.exportResearchLeads(sdb, sm, { org: A, sort: 'corridor', dir: 'asc' })
      assert.ok(exp.success); assert.equal(exp.data.rows, 8)
      assert.ok(exp.data.csv.startsWith('﻿Research ID,Client,'), 'BOM and readable headers')
      assert.ok(!/@mail\.test|Buyer \d|\+9198/.test(exp.data.csv), 'no PII in CSV')
      const a = await one(`SELECT actor_role, metadata FROM public.platform_audit_logs WHERE actor_user_id=$1 AND action='research.leads_exported' ORDER BY created_at DESC LIMIT 1`, [analyst.uid])
      assert.equal(a.actor_role, 'sales_manager'); assert.equal(a.metadata.rows, 8); assert.equal(a.metadata.filters.org, A)
    })

    await test('taking away view also takes away export; grants and revocations are audited', async () => {
      assert.ok((await research.setGrant(sdb, po, analyst.uid, 'researchDataView', false)).success)
      assert.deepEqual(await research.researchAccess(sdb, sm), { view: false, export: false })
      const active = await q(`SELECT capability FROM public.platform_staff_capabilities WHERE user_id=$1 AND revoked_at IS NULL`, [analyst.uid])
      assert.equal(active.length, 0)
      const acts = (await q(`SELECT action, metadata->>'capability' cap FROM public.platform_audit_logs WHERE target_entity_id=$1 AND action LIKE 'research.access_%' ORDER BY created_at`, [analyst.uid])).map((x) => `${x.action}:${x.cap}`)
      assert.deepEqual(acts, ['research.access_granted:researchDataView', 'research.access_granted:researchDataExport', 'research.access_revoked:researchDataView', 'research.access_revoked:researchDataExport'])
      assert.equal((await research.setGrant(sdb, po, boss.uid, 'researchDataView', true)).status, 400, 'the Platform Owner needs no grant')
    })

    await test('withdrawing consent removes the workspace at once; every consent and agreement change is audited', async () => {
      await c.query(`SELECT public.set_research_owner_consent($1, false, $2, $3, 'Owner Person')`, [A, owner.uid, owner.pid])
      assert.equal((await rowsFor(A)).length, 0)
      const r = await research.listResearchLeads(sdb, po, { org: A }); assert.ok(r.success); assert.equal(r.data.total, 0)
      const org = (await q(`SELECT action FROM public.org_audit_logs WHERE org_id=$1 AND action LIKE 'research.%' ORDER BY created_at, action`, [A])).map((x) => x.action)
      assert.deepEqual(org, ['research.consent_given', 'research.consent_withdrawn', 'research.agreement_recorded', 'research.consent_given', 'research.consent_withdrawn'])
      const plat = await q(`SELECT action, actor_role FROM public.platform_audit_logs WHERE target_entity_id=$1 AND action LIKE 'research.agreement_%'`, [A])
      assert.deepEqual(plat.map((x) => [x.action, x.actor_role]), [['research.agreement_recorded', 'super_admin']])
      // Re-saving the same value is a no-op (no duplicate audit rows).
      await c.query(`SELECT public.set_research_owner_consent($1, false, $2, $3, 'Owner Person')`, [A, owner.uid, owner.pid])
      assert.equal((await q(`SELECT 1 FROM public.org_audit_logs WHERE org_id=$1 AND action LIKE 'research.consent%'`, [A])).length, 4)
    })

    await test('clearing the agreement through the DAL is Platform Owner only and audited', async () => {
      assert.equal((await research.setAgreement(sdb, sm, A, null)).status, 403)
      const r = await research.setAgreement(sdb, { ...po, label: 'Platform Owner' }, A, null)
      assert.ok(r.success); assert.equal(r.data.active, false)
      assert.equal((await one(`SELECT research_agreement_ref FROM public.organisations WHERE id=$1`, [A])).research_agreement_ref, null)
      assert.ok(await one(`SELECT 1 FROM public.platform_audit_logs WHERE target_entity_id=$1 AND action='research.agreement_cleared'`, [A]))
    })
  } finally {
    // Audit rows are append-only and stay; everything else this test made is removed.
    const tidy = (sql, p) => c.query(sql, p).catch(() => {})
    await tidy(`DELETE FROM public.platform_staff_capabilities WHERE user_id = ANY($1)`, [users])
    await tidy(`DELETE FROM public.platform_users WHERE user_id = ANY($1)`, [users])
    for (const o of orgs) {
      await tidy(`DELETE FROM public.leads_all WHERE org_id = $1`, [o])
      await tidy(`DELETE FROM public.org_members WHERE org_id = $1`, [o])
      await tidy(`DELETE FROM public.organisations WHERE id = $1`, [o])
    }
    await tidy(`DELETE FROM auth.users WHERE id = ANY($1)`, [users])
    if (!marked) await c.query(`DELETE FROM public.deployment_environment WHERE note = 'p71'`)
    await c.end()
  }
  console.log(`\n${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
