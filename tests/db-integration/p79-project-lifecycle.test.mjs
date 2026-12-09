// tests/db-integration/p79-project-lifecycle.test.mjs — project lifecycle (migration 20260135, lib/dal/project-lifecycle.ts,
// lib/dal/deletion.ts) against the local Supabase stack: a category change converts every unit in one step or makes the
// project Mixed use; a project with live business cannot be deleted but can be marked Completed; a clean delete keeps the
// project's leads (project cleared) and drops its id from teams and routing rules; owners/admins are alerted.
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
  const L = await jiti.import(path.join(root, 'lib/dal/project-lifecycle.ts'))
  const D = await jiti.import(path.join(root, 'lib/dal/deletion.ts'))
  const { createServiceClient } = await jiti.import(path.join(root, 'lib/supabase/server.ts'))
  const pg = await import('pg')
  const db = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await db.connect()
  const one = async (s, p) => (await db.query(s, p)).rows[0]
  const service = createServiceClient()

  console.log('P79 — PROJECT LIFECYCLE (20260135)')
  const { data: au, error: auErr } = await service.auth.admin.createUser({ email: `p79-${RUN}@repx-mail-check.com`, password: `Pw-${RUN}-Xy9!long`, email_confirm: true, user_metadata: { full_name: 'Owner P79' } })
  if (auErr) throw auErr
  const actor = (await one('SELECT id FROM public.profiles WHERE auth_user_id=$1', [au.user.id])).id
  const org = (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Life ${RUN}`, `life-${RUN}`])).id
  const other = (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Life2 ${RUN}`, `life2-${RUN}`])).id
  await db.query(`INSERT INTO public.org_members (org_id, profile_id, role) VALUES ($1,$2,'owner')`, [org, actor])
  const project = async (name, category = 'apartments', o = org) => (await one(`INSERT INTO public.projects (org_id, name, slug, category) VALUES ($1,$2,$3,$4) RETURNING id`,
    [o, name, `${name.toLowerCase().replace(/\W+/g, '-')}-${RUN}`, category])).id
  const unit = async (p, n, o = org) => (await one(`INSERT INTO public.inventory_items (org_id, project_id, unit_number, category, area_value, bhk_config, total_price, status)
    VALUES ($1,$2,$3,'apartments',1000,'2BHK',9000000,'available') RETURNING id`, [o, p, n])).id

  try {
    await test('category change, convert: all 15 units move with the project in one step (and it is audited)', async () => {
      const p = await project('Skyline')
      for (let i = 1; i <= 15; i++) await unit(p, `S-${i}`)
      // a plain update is still refused while units differ (20260091) — the migration prompt is the way through
      await assert.rejects(db.query(`UPDATE public.projects SET category='villas_gated_communities' WHERE id=$1`, [p]), /categor/i)
      assert.deepEqual(await L.unitsOutsideCategory(org, p, 'villas_gated_communities'), { apartments: 15 })
      const r = await L.changeProjectCategory(org, p, 'villas_gated_communities', 'convert', actor)
      assert.deepEqual(r, { category: 'villas_gated_communities', units_converted: 15 })
      assert.equal((await one('SELECT category FROM public.projects WHERE id=$1', [p])).category, 'villas_gated_communities')
      assert.equal(Number((await one(`SELECT count(*) AS n FROM public.inventory_items WHERE project_id=$1 AND category='villas_gated_communities'`, [p])).n), 15)
      assert.deepEqual(await L.unitsOutsideCategory(org, p, 'villas_gated_communities'), {})
      const a = await one(`SELECT metadata FROM public.org_audit_logs WHERE org_id=$1 AND action='project.category_changed' AND target_id=$2`, [org, p])
      assert.equal(a.metadata.units_converted, 15); assert.equal(a.metadata.from, 'apartments'); assert.equal(a.metadata.mode, 'convert')
    })

    await test('category change, mixed: the project becomes Mixed use and its units stay as they are', async () => {
      const p = await project('Harbour')
      for (let i = 1; i <= 3; i++) await unit(p, `H-${i}`)
      const r = await L.changeProjectCategory(org, p, 'commercial_sale', 'mixed', actor)
      assert.deepEqual(r, { category: 'mixed_use', units_converted: 0 })
      assert.equal(Number((await one(`SELECT count(*) AS n FROM public.inventory_items WHERE project_id=$1 AND category='apartments'`, [p])).n), 3)
      assert.deepEqual(await L.unitsOutsideCategory(org, p, 'mixed_use'), {}, 'nothing to migrate for Mixed use')
    })

    await test('another workspace cannot change the category; the function is not callable by app roles', async () => {
      const p = await project('Private')
      const r = await L.changeProjectCategory(other, p, 'plotted_developments', 'convert', actor)
      assert.equal(r.status, 404)
      assert.equal((await one('SELECT category FROM public.projects WHERE id=$1', [p])).category, 'apartments')
      for (const fn of ['project_change_category(uuid,uuid,project_category,text,uuid)', 'project_forget_references()']) {
        for (const role of ['anon', 'authenticated']) {
          assert.equal((await one(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS ok`, [role, `public.${fn}`])).ok, false, `${role} on ${fn}`)
        }
      }
      await assert.rejects(db.query(`SELECT public.project_change_category($1,$2,'apartments','sideways',$3)`, [p, org, actor]), /unknown mode/)
    })

    await test('a project with a booking cannot be deleted; Mark as Completed keeps everything and alerts admins', async () => {
      const p = await project('Orchid')
      const u = await unit(p, 'O-1')
      const lead = (await one(`INSERT INTO public.leads_all (org_id, name, phone, project_id) VALUES ($1,'Buyer P79','+919000079001',$2) RETURNING id`, [org, p])).id
      await db.query(`SELECT * FROM public.book_unit_atomic($1,$2,$3,9000000)`, [u, lead, actor])
      const blockers = await D.projectDeleteBlockers(org, p)
      assert.ok(blockers.some((b) => b.what === 'booking' && b.count === 1))
      assert.ok(blockers.some((b) => b.what.startsWith('unit on hold')))
      assert.match(D.describeBlockers(blockers), /1 booking/)
      assert.deepEqual(await D.projectDeleteBlockers(other, p), [], 'another workspace sees nothing of it')
      await L.projectAlert({ orgId: org, projectId: p, projectName: 'Orchid', event: 'delete_blocked', who: 'Owner P79', detail: D.describeBlockers(blockers) })
      assert.equal(await L.markProjectCompleted(other, p), false, 'not from another workspace')
      assert.equal(await L.markProjectCompleted(org, p), true)
      assert.equal(await L.markProjectCompleted(org, p), false, 'already completed')
      assert.equal((await one('SELECT status FROM public.projects WHERE id=$1', [p])).status, 'completed')
      assert.equal(Number((await one('SELECT count(*) AS n FROM public.bookings WHERE inventory_id=$1', [u])).n), 1, 'booking kept')
      await L.projectAlert({ orgId: org, projectId: p, projectName: 'Orchid', event: 'completed', who: 'Owner P79' })
      const n = await one(`SELECT count(*) FILTER (WHERE title LIKE 'Orchid could not be deleted') AS blocked, count(*) FILTER (WHERE title LIKE 'Orchid is marked Completed') AS done
        FROM public.notifications WHERE org_id=$1 AND recipient_profile_id=$2`, [org, actor])
      assert.equal(Number(n.blocked), 1); assert.equal(Number(n.done), 1)
      const e = await one(`SELECT count(*) AS n FROM public.customer_email_log WHERE org_id=$1 AND kind='project_update'`, [org])
      assert.ok(Number(e.n) >= 2, 'project update e-mails queued')
    })

    await test('a clean delete keeps leads (project cleared), drops the id from teams and routing rules, and alerts once', async () => {
      const p = await project('Meadow')
      const keep = await project('Keeper')
      for (let i = 1; i <= 4; i++) await unit(p, `M-${i}`)
      const lead = (await one(`INSERT INTO public.leads_all (org_id, name, phone, project_id) VALUES ($1,'Lead P79','+919000079002',$2) RETURNING id`, [org, p])).id
      const team = (await one(`INSERT INTO public.teams (org_id, name, project_ids) VALUES ($1,$2,$3) RETURNING id`, [org, `T ${RUN}`, [p, keep]])).id
      const rule = (await one(`INSERT INTO public.routing_rules (org_id, name, team_id, match_project_ids) VALUES ($1,'By project',$2,$3) RETURNING id`, [org, team, [p, keep]])).id
      assert.deepEqual(await D.projectDeleteBlockers(org, p), [])
      await db.query('DELETE FROM public.projects WHERE id=$1 AND org_id=$2', [p, org])
      const l = await one('SELECT id, project_id FROM public.leads_all WHERE id=$1', [lead])
      assert.ok(l, 'the lead is kept'); assert.equal(l.project_id, null)
      assert.equal(Number((await one('SELECT count(*) AS n FROM public.inventory_items WHERE project_id=$1', [p])).n), 0)
      assert.deepEqual((await one('SELECT project_ids FROM public.teams WHERE id=$1', [team])).project_ids, [keep])
      assert.deepEqual((await one('SELECT match_project_ids FROM public.routing_rules WHERE id=$1', [rule])).match_project_ids, [keep])
      await L.projectAlert({ orgId: org, projectId: p, projectName: 'Meadow', event: 'deleted', who: 'Owner P79' })
      await L.projectAlert({ orgId: org, projectId: p, projectName: 'Meadow', event: 'deleted', who: 'Owner P79' })
      assert.equal(Number((await one(`SELECT count(*) AS n FROM public.notifications WHERE org_id=$1 AND title='Meadow was deleted'`, [org])).n), 1, 'deduplicated')
    })

    await test('the e-mail kind check accepts project_update and keeps every earlier kind', async () => {
      const def = (await one(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname='customer_email_log_kind_check'`)).d
      for (const k of ['project_update', 'executive_brief', 'support_staff', 'welcome', 'plot_map_published']) assert.ok(def.includes(`'${k}'`), k)
      const kinds = (await one(`SELECT array_agg(DISTINCT kind) AS k FROM public.customer_email_log WHERE org_id=$1`, [org])).k
      assert.deepEqual(kinds, ['project_update'])
    })
  } finally {
    await db.query('DELETE FROM public.organisations WHERE id = ANY($1)', [[org, other]]).catch(() => {})
    await service.auth.admin.deleteUser(au.user.id).catch(() => {})
    await db.end()
  }
  console.log(`\nP79 — ${passed} checks passed`)
}

main().catch((e) => { console.error(e); process.exit(1) })
