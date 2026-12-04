// tests/db-integration/p74-project-import.test.mjs — Rio Project & Inventory Importer against a real database
// (migration 20260130): the three tables, the hand-over bucket and both functions are server-only; only active owners,
// admins and managers of the workspace can import or undo; a project in another workspace is refused; a new project and
// its units are saved in one transaction with a batch and an audit entry; a duplicate, an invalid row or the plan limit
// saves nothing at all (not even the new project); undo works within 7 days and is refused once a unit's status changes, it is booked,
// linked to a lead, or the import is older than 7 days; learned aliases stay in their workspace.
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
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); console.error(e); throw e } }

async function main() {
  if (!globalThis.WebSocket) globalThis.WebSocket = class UnusedRealtimeTransport {}
  const jiti = createJiti(import.meta.url, { alias: { '@': root } })
  const { createServiceClient } = await jiti.import(path.join(root, 'lib/supabase/server.ts'))
  const D = await jiti.import(path.join(root, 'lib/import/project-draft.ts'))
  const X = await jiti.import(path.join(root, 'lib/import/project-extract.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (sql, args) => (await c.query(sql, args)).rows[0]
  console.log('P74 — PROJECT & INVENTORY IMPORTER')

  const org = async (tag) => (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Import ${tag} ${RUN}`, `p74${tag}-${RUN}`])).id
  const orgA = await org('a'), orgB = await org('b'), orgC = await org('c')
  const authIds = []
  const person = async (label, orgId, role, status = 'active') => {
    const id = crypto.randomUUID(); authIds.push(id)
    await c.query(`INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud)
      VALUES ($1, '00000000-0000-0000-0000-000000000000', $2, '', now(), '{}', '{}', now(), now(), 'authenticated', 'authenticated')`, [id, `p74-${label}-${RUN}@example.test`])
    const p = await one('SELECT id FROM public.profiles WHERE auth_user_id = $1', [id]) ?? await one('INSERT INTO public.profiles (auth_user_id, full_name) VALUES ($1, $2) RETURNING id', [id, label])
    await c.query(`UPDATE public.profiles SET full_name = $2 WHERE id = $1`, [p.id, label])
    if (orgId) await c.query(`INSERT INTO public.org_members (org_id, profile_id, role, status) VALUES ($1, $2, $3, $4)`, [orgId, p.id, role, status])
    return p.id
  }
  const owner = await person('Owner A', orgA, 'owner')
  const manager = await person('Manager A', orgA, 'manager')
  const roleless = {}
  for (const r of ['team_lead', 'sales_exec', 'post_sales', 'readonly']) roleless[r] = await person(`${r} A`, orgA, r)
  const inactive = await person('Inactive manager', orgA, 'manager', 'deactivated')
  const ownerB = await person('Owner B', orgB, 'owner')
  const ownerC = await person('Owner C', orgC, 'owner')

  const unit = (code, extra = {}) => ({ ...D.emptyUnit(), code, area: 200, areaUnit: 'sqyd', facing: 'East', ...extra })
  const body = (orgId, units, extra = {}) => D.CommitBodySchema.parse({
    orgId, mode: 'new', projectId: null, fileKind: 'pdf', fileSha256: 'b'.repeat(64),
    draft: { project: { ...D.emptyProject(), name: `Green Meadows ${RUN}`, kind: 'plotted', baseRate: 45000, baseRateUnit: 'sqyd', approvalNumber: 'HMDA LP 123/2024', approvalAuthority: 'HMDA' }, units, source: 'ai', layoutImage: false, notes: [] },
    ...extra,
  })
  const commit = (orgId, actor, b) => sdb.rpc('project_import_commit', { p_org: orgId, p_actor: actor, p_payload: D.toCommitPayload(b) })
  const undo = (orgId, actor, batch) => sdb.rpc('project_import_undo', { p_org: orgId, p_actor: actor, p_batch: batch })
  const count = async (sql, args) => Number((await one(sql, args)).n)

  try {
    await test('tables, functions and the hand-over bucket are closed to visitors and signed-in users', async () => {
      for (const t of ['project_import_extractions', 'project_import_batches', 'project_import_aliases']) {
        assert.equal((await one(`SELECT relrowsecurity AS r FROM pg_class WHERE oid = $1::regclass`, [`public.${t}`])).r, true, t)
        for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
          assert.equal((await one(`SELECT has_table_privilege($1, $2, $3) AS ok`, [role, `public.${t}`, priv])).ok, false, `${role} ${priv} ${t}`)
        }
      }
      for (const f of ['public.project_import_commit(uuid, uuid, jsonb)', 'public.project_import_undo(uuid, uuid, uuid)', 'public.project_import_assert_role(uuid, uuid)']) {
        for (const role of ['anon', 'authenticated']) assert.equal((await one(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS ok`, [role, f])).ok, false, `${role} ${f}`)
      }
      const b = await one(`SELECT public, file_size_limit FROM storage.buckets WHERE id = 'project-import-tmp'`)
      assert.equal(b.public, false); assert.equal(Number(b.file_size_limit), 15 * 1024 * 1024)
    })

    await test('only active owners, admins and managers of the workspace can import (403)', async () => {
      for (const [label, actor, o] of [...Object.entries(roleless).map(([r, id]) => [r, id, orgA]), ['deactivated', inactive, orgA], ['other workspace owner', ownerB, orgA]]) {
        const { error } = await commit(o, actor, body(o, [unit('Z-1')]))
        assert.match(error?.message ?? '', /only owners, admins and managers/, label)
        assert.equal(D.commitErrorMessage(error.message).status, 403, label)
      }
      assert.equal(await count(`SELECT count(*) AS n FROM public.projects WHERE org_id = $1`, [orgA]), 0)
    })

    let batchA, projectA
    await test('a new project and its units are saved together, with a batch and an audit entry', async () => {
      const { data, error } = await commit(orgA, manager, body(orgA, [unit('P-1'), unit('P-2', { corner: true, price: 9500000 }), unit('P-3', { phase: 'Phase 2' })]))
      assert.equal(error, null, error?.message)
      assert.equal(data.unit_count, 3); assert.equal(data.created_project, true)
      batchA = data.batch_id; projectA = data.project_id
      const p = await one(`SELECT name, category, status, rera_number, approval_authority, org_id FROM public.projects WHERE id = $1`, [projectA])
      assert.equal(p.org_id, orgA); assert.equal(p.category, 'plotted_developments'); assert.equal(p.status, 'launched'); assert.equal(p.approval_authority, 'HMDA')
      const units = (await c.query(`SELECT unit_number, category, status, area_value, area_unit, plot_area, facing, is_corner_plot, total_price, custom_attributes, import_reference_id FROM public.inventory_items WHERE project_id = $1 ORDER BY unit_number`, [projectA])).rows
      assert.deepEqual(units.map((u) => u.unit_number), ['P-1', 'P-2', 'P-3'])
      assert.ok(units.every((u) => u.category === 'plotted_developments' && u.status === 'available' && u.import_reference_id === batchA))
      assert.equal(Number(units[0].total_price), 9_000_000, 'rate × area'); assert.equal(Number(units[1].total_price), 9_500_000); assert.equal(units[1].is_corner_plot, true)
      assert.equal(units[2].custom_attributes.phase, 'Phase 2')
      const b = await one(`SELECT org_id, project_id, created_project, actor_profile_id, unit_count, status, source FROM public.project_import_batches WHERE id = $1`, [batchA])
      assert.deepEqual({ ...b }, { org_id: orgA, project_id: projectA, created_project: true, actor_profile_id: manager, unit_count: 3, status: 'committed', source: 'ai' })
      const a = await one(`SELECT actor_profile_id, actor_label, action, metadata FROM public.org_audit_logs WHERE org_id = $1 AND action = 'project.imported'`, [orgA])
      assert.equal(a.actor_profile_id, manager); assert.equal(a.actor_label, 'Manager A'); assert.equal(a.metadata.batch_id, batchA); assert.equal(a.metadata.unit_count, 3)
    })

    await test('adding to an existing project: another workspace’s project is refused; duplicates cancel everything', async () => {
      const existing = (u) => body(orgA, u, { mode: 'existing', projectId: projectA })
      const { error: cross } = await commit(orgB, ownerB, { ...existing([unit('X-1')]), orgId: orgB })
      assert.match(cross?.message ?? '', /project import:/, 'workspace B cannot add to workspace A’s project')
      const before = await count(`SELECT count(*) AS n FROM public.inventory_items WHERE project_id = $1`, [projectA])
      const { error: dupe } = await commit(orgA, owner, existing([unit('P-4'), unit('P-2')]))
      assert.match(dupe?.message ?? '', /P-2.*already in this project/)
      assert.equal(D.commitErrorMessage(dupe.message).status, 409)
      const { error: twice } = await commit(orgA, owner, existing([unit('Q-1'), unit('q-1 ')]))
      assert.ok(twice, 'the same code twice in one file is refused')
      assert.equal(await count(`SELECT count(*) AS n FROM public.inventory_items WHERE project_id = $1`, [projectA]), before, 'nothing was added')
      const { data, error } = await commit(orgA, owner, existing([unit('P-4'), unit('P-5')]))
      assert.equal(error, null, error?.message); assert.equal(data.created_project, false); assert.equal(data.project_id, projectA)
    })

    await test('an invalid row rolls back the whole import, including the new project', async () => {
      const b = body(orgA, [unit('R-1'), unit('R-2')])
      const payload = D.toCommitPayload(b); payload.project.name = `Rollback ${RUN}`
      payload.units[1].area_value = null
      const { error } = await sdb.rpc('project_import_commit', { p_org: orgA, p_actor: owner, p_payload: payload })
      assert.ok(error, 'refused')
      assert.equal(await count(`SELECT count(*) AS n FROM public.projects WHERE org_id = $1 AND name = $2`, [orgA, `Rollback ${RUN}`]), 0)
      assert.equal(await count(`SELECT count(*) AS n FROM public.inventory_items WHERE org_id = $1 AND unit_number LIKE 'R-%'`, [orgA]), 0)
    })

    await test('the plan limit refuses the import and saves nothing (402)', async () => {
      const v = await one(`SELECT v.id, v.max_inventory_units AS max FROM public.subscription_plan_versions v JOIN public.subscription_plans p ON p.id = v.plan_id WHERE p.code = 'trial_developer' AND v.is_current`)
      await c.query(`INSERT INTO public.org_subscriptions (org_id, plan_version_id, status, billing_cycle, included_seats, additional_seats, current_period_start, current_period_end)
        VALUES ($1, $2, 'trial', 'monthly', 1, 0, now(), now() + interval '14 days')`, [orgC, v.id])
      const units = Array.from({ length: v.max + 1 }, (_, i) => unit(`L-${i + 1}`))
      const { error } = await commit(orgC, ownerC, body(orgC, units))
      assert.match(error?.message ?? '', /plan limit/)
      const m = D.commitErrorMessage(error.message)
      assert.equal(m.status, 402); assert.match(m.message, new RegExp(`${v.max} inventory units`))
      assert.equal(await count(`SELECT count(*) AS n FROM public.projects WHERE org_id = $1`, [orgC]), 0, 'the new project is rolled back too')
      assert.equal(await count(`SELECT count(*) AS n FROM public.project_import_batches WHERE org_id = $1`, [orgC]), 0)
      const ok = await commit(orgC, ownerC, body(orgC, units.slice(0, 5)))
      assert.equal(ok.error, null, 'within the limit it works')
    })

    await test('undo is refused for other roles and workspaces, and once a unit is booked or linked to a lead', async () => {
      for (const [actor, o] of [[roleless.sales_exec, orgA], [ownerB, orgB]]) {
        const { error } = await undo(o, actor, batchA)
        assert.ok(error, 'refused')
      }
      await c.query(`UPDATE public.inventory_items SET status = 'booked' WHERE project_id = $1 AND unit_number = 'P-1'`, [projectA])
      const booked = await undo(orgA, owner, batchA)
      assert.match(booked.error?.message ?? '', /held, booked, sold or blocked/)
      await c.query(`UPDATE public.inventory_items SET status = 'available' WHERE project_id = $1 AND unit_number = 'P-1'`, [projectA])
      const lead = await one(`INSERT INTO public.leads_all (org_id, name, phone, source, status) VALUES ($1, 'Buyer', $2, 'website', 'new') RETURNING id`, [orgA, `+9190000${RUN.slice(0, 5).replace(/\D/g, '1').padEnd(5, '1')}`])
      const p2 = await one(`SELECT id FROM public.inventory_items WHERE project_id = $1 AND unit_number = 'P-2'`, [projectA])
      await c.query(`INSERT INTO public.lead_unit_links (lead_id, unit_id, org_id, source) VALUES ($1, $2, $3, 'rep')`, [lead.id, p2.id, orgA])
      const linked = await undo(orgA, owner, batchA)
      assert.match(linked.error?.message ?? '', /already in use \(lead_unit_links\)/)
      assert.equal(await count(`SELECT count(*) AS n FROM public.inventory_items WHERE import_reference_id = $1`, [batchA]), 3, 'nothing removed')
    })

    await test('undo removes the units and the project it created, once, with an audit entry; refused after 7 days', async () => {
      // A unit the file already marked as sold does not block undo; only a status changed since the import does.
      const { data: fresh } = await commit(orgB, ownerB, body(orgB, [unit('U-1'), unit('U-2', { status: 'sold' }), unit('U-3')]))
      assert.deepEqual(Object.values((await one(`SELECT unit_statuses AS s FROM public.project_import_batches WHERE id = $1`, [fresh.batch_id])).s).sort(), ['available', 'available', 'sold'])
      await c.query(`UPDATE public.inventory_items SET status = 'available' WHERE import_reference_id = $1 AND unit_number = 'U-2'`, [fresh.batch_id])
      const changed = await undo(orgB, ownerB, fresh.batch_id)
      assert.match(changed.error?.message ?? '', /held, booked, sold or blocked/, 'a sold unit put back on sale counts as a change')
      await c.query(`UPDATE public.inventory_items SET status = 'sold' WHERE import_reference_id = $1 AND unit_number = 'U-2'`, [fresh.batch_id])
      const { data, error } = await undo(orgB, ownerB, fresh.batch_id)
      assert.equal(error, null, error?.message)
      assert.equal(data.units_removed, 3); assert.equal(data.project_removed, true)
      assert.equal(await count(`SELECT count(*) AS n FROM public.projects WHERE id = $1`, [fresh.project_id]), 0)
      assert.equal((await one(`SELECT status FROM public.project_import_batches WHERE id = $1`, [fresh.batch_id])).status, 'undone')
      assert.equal(await count(`SELECT count(*) AS n FROM public.org_audit_logs WHERE org_id = $1 AND action = 'project.import_undone'`, [orgB]), 1)
      const again = await undo(orgB, ownerB, fresh.batch_id)
      assert.match(again.error?.message ?? '', /already undone/)
      const { data: old } = await commit(orgB, ownerB, body(orgB, [unit('V-1')]))
      await c.query(`UPDATE public.project_import_batches SET created_at = now() - interval '8 days' WHERE id = $1`, [old.batch_id])
      const late = await undo(orgB, ownerB, old.batch_id)
      assert.match(late.error?.message ?? '', /7 days/)
    })

    await test('learned aliases are saved per workspace, checked, and never seen by another workspace', async () => {
      await X.saveLearned(sdb, orgA, owner, { column: { 'Extent (Gaj)': 'area', Remarks: 'password' }, facing: { 'E/F': 'East', Park: 'Sideways' }, status: { 'Landowner share': 'blocked' } })
      const a = await X.loadLearned(sdb, orgA)
      assert.equal(a.column['extent gaj'], 'area'); assert.equal(a.facing['e f'], 'East'); assert.equal(a.status['landowner share'], 'blocked')
      assert.equal(a.column.remarks, undefined, 'an unknown field is not saved'); assert.equal(a.facing.park, undefined, 'an unknown facing is not saved')
      const b = await X.loadLearned(sdb, orgB)
      assert.deepEqual(b, { column: {}, facing: {}, status: {}, area_unit: {} })
      const { error } = await sdb.from('project_import_aliases').insert({ org_id: orgB, kind: 'buyer', alias_key: 'x', value: 'y' })
      assert.ok(error, 'only column / facing / status / area_unit kinds')
    })
  } finally {
    await c.query(`DELETE FROM public.lead_unit_links WHERE org_id = ANY($1)`, [[orgA, orgB, orgC]]).catch(() => {})
    await c.query(`DELETE FROM public.leads_all WHERE org_id = ANY($1)`, [[orgA, orgB, orgC]]).catch(() => {})
    await c.query(`DELETE FROM public.inventory_items WHERE org_id = ANY($1)`, [[orgA, orgB, orgC]]).catch(() => {})
    await c.query(`DELETE FROM public.projects WHERE org_id = ANY($1)`, [[orgA, orgB, orgC]]).catch(() => {})
    await c.query(`DELETE FROM public.org_subscriptions WHERE org_id = ANY($1)`, [[orgA, orgB, orgC]]).catch(() => {})
    await c.query(`DELETE FROM public.org_members WHERE org_id = ANY($1)`, [[orgA, orgB, orgC]]).catch(() => {})
    await c.query(`DELETE FROM public.organisations WHERE id = ANY($1)`, [[orgA, orgB, orgC]]).catch((e) => console.error('cleanup', e.message))
    await c.query(`DELETE FROM auth.users WHERE id = ANY($1)`, [authIds]).catch(() => {})
    const left = await one(`SELECT (SELECT count(*) FROM public.project_import_batches WHERE org_id = ANY($1)) + (SELECT count(*) FROM public.project_import_aliases WHERE org_id = ANY($1)) AS n`, [[orgA, orgB, orgC]])
    assert.equal(Number(left.n), 0, 'import records are removed with the workspace')
    await c.end()
  }
  console.log(`\nP74: ${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
