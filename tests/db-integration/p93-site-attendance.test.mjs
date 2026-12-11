// tests/db-integration/p93-site-attendance.test.mjs — geo-fenced site attendance (migration 20260150) against a real database:
// server-computed geo status, one open check-in, approval/revert rules per role, the payroll sync flip on revert,
// pending/rejected never queued, append-only audit, manager team scope, and cross-tenant negatives.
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
  const D = await jiti.import(path.join(root, 'lib/dal/attendance.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (sql, args) => (await c.query(sql, args)).rows[0]
  console.log('P93 — SITE ATTENDANCE (geo status, approvals, revert + payroll flip, audit, scope, tenancy)')

  const mkUser = async (label) => {
    const id = crypto.randomUUID()
    await c.query(`INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud)
      VALUES ($1, '00000000-0000-0000-0000-000000000000', $2, 'x', now(), '{"provider":"email"}', '{}', now(), now(), 'authenticated', 'authenticated')`, [id, `p93-${label}-${RUN}@repx.test`])
    const p = await one('SELECT id FROM public.profiles WHERE auth_user_id = $1', [id])
    return p ? p.id : (await one('INSERT INTO public.profiles (auth_user_id, full_name) VALUES ($1, $2) RETURNING id', [id, label])).id
  }
  const mkOrg = async (tag) => (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Att ${tag} ${RUN}`, `p93${tag}-${RUN}`])).id
  const A = await mkOrg('a'), B = await mkOrg('b')
  const owner = await mkUser('owner'), manager = await mkUser('manager'), mgr2 = await mkUser('mgr2'), asha = await mkUser('asha'), ravi = await mkUser('ravi'), bOwner = await mkUser('bowner')
  const member = (org, p, role, status = 'active') => c.query(`INSERT INTO public.org_members (org_id, profile_id, role, status) VALUES ($1,$2,$3,$4)`, [org, p, role, status])
  await member(A, owner, 'owner'); await member(A, manager, 'manager'); await member(A, mgr2, 'manager'); await member(A, asha, 'sales_exec'); await member(A, ravi, 'sales_exec'); await member(B, bOwner, 'owner')
  const SITE = { lat: 17.385, lng: 78.4867 }
  const mkProject = async (org, s, withGeo = true) => (await one(`INSERT INTO public.projects (org_id, name, slug, category, latitude, longitude, geofence_radius_m) VALUES ($1,$2,$3,'plotted_developments',$4,$5,300) RETURNING id`, [org, `Vista ${s}`, `${s}-${RUN}`, withGeo ? SITE.lat : null, withGeo ? SITE.lng : null])).id
  const projA = await mkProject(A, 'a'), projNoGeo = await mkProject(A, 'ng', false), projB = await mkProject(B, 'b')
  const near = { lat: SITE.lat + 0.0005, lng: SITE.lng }        // ≈ 56 m
  const far = { lat: SITE.lat + 0.02, lng: SITE.lng }           // ≈ 2.2 km
  const state = async (id) => one('SELECT approval_status, payroll_sync_status, reviewed_by, payroll_synced_at FROM public.site_attendance_logs WHERE id=$1', [id])
  const audit = async (id) => (await c.query('SELECT event, from_status, to_status, from_sync_status, to_sync_status, reason FROM public.site_attendance_audit_logs WHERE log_id=$1 ORDER BY created_at, id', [id])).rows
  const fail = (p, re) => assert.rejects(p, re)
  const checkout = async (org, p) => D.checkOut(org, p)

  try {
    await test('client roles have no access to either table or the transition functions', async () => {
      for (const role of ['anon', 'authenticated']) {
        await c.query('BEGIN'); await c.query(`SET LOCAL ROLE ${role}`)
        await fail(() => c.query('SELECT 1 FROM public.site_attendance_logs LIMIT 1'), /permission denied/)
        await c.query('ROLLBACK')
        await c.query('BEGIN'); await c.query(`SET LOCAL ROLE ${role}`)
        await fail(() => c.query('SELECT 1 FROM public.site_attendance_audit_logs LIMIT 1'), /permission denied/)
        await c.query('ROLLBACK')
        await c.query('BEGIN'); await c.query(`SET LOCAL ROLE ${role}`)
        await fail(() => c.query(`SELECT public.site_attendance_transition($1,$2,$3,'approved',null)`, [A, crypto.randomUUID(), owner]), /permission denied/)
        await c.query('ROLLBACK')
      }
      assert.ok((await one(`SELECT relrowsecurity r FROM pg_class WHERE oid='public.site_attendance_logs'::regclass`)).r)
      assert.ok((await one(`SELECT relrowsecurity r FROM pg_class WHERE oid='public.site_attendance_audit_logs'::regclass`)).r)
    })

    await test('the server computes geo status: in zone, out of zone with distance, and no GPS (fix missing or project without coordinates)', async () => {
      const ok = await D.checkIn(A, asha, { projectId: projA, ...near, accuracyM: 12 })
      assert.equal(ok.ok, true); assert.equal(ok.geoStatus, 'in_zone'); assert.ok(ok.distanceM > 30 && ok.distanceM < 90, `~56 m, got ${ok.distanceM}`)
      assert.equal(ok.record.approval_status, 'pending'); assert.equal(ok.record.payroll_sync_status, 'not_synced')
      await checkout(A, asha)
      const out = await D.checkIn(A, asha, { projectId: projA, ...far })
      assert.equal(out.geoStatus, 'out_of_zone'); assert.ok(out.distanceM > 2000 && out.distanceM < 2500); await checkout(A, asha)
      const none = await D.checkIn(A, asha, { projectId: projA })
      assert.equal(none.geoStatus, 'no_gps'); assert.equal(none.distanceM, null); assert.equal(none.record.check_in_lat, null); await checkout(A, asha)
      const noSite = await D.checkIn(A, asha, { projectId: projNoGeo, ...near })
      assert.equal(noSite.geoStatus, 'no_gps', 'a project without coordinates cannot be measured'); await checkout(A, asha)
    })

    await test('one open check-in per person; check-out once; another workspace’s project is not found', async () => {
      assert.equal((await D.checkIn(A, ravi, { projectId: projA, ...near })).ok, true)
      const again = await D.checkIn(A, ravi, { projectId: projA, ...near }); assert.equal(again.ok, false); assert.equal(again.status, 409)
      assert.equal((await D.checkOut(A, ravi)).ok, true)
      const twice = await D.checkOut(A, ravi); assert.equal(twice.ok, false); assert.equal(twice.status, 409)
      const cross = await D.checkIn(A, ravi, { projectId: projB, ...near }); assert.equal(cross.ok, false); assert.equal(cross.status, 404)
    })

    await test('the database refuses a stranger, an inactive member, and a project from another organisation', async () => {
      const ins = (org, p, proj) => c.query(`INSERT INTO public.site_attendance_logs (org_id, profile_id, project_id, geo_status) VALUES ($1,$2,$3,'no_gps')`, [org, p, proj])
      await fail(() => ins(A, bOwner, projA), /not an active member/)
      await fail(() => ins(A, owner, projB), /another organisation/)
      const ghost = await mkUser('ghost'); await member(A, ghost, 'sales_exec', 'suspended')
      await fail(() => ins(A, ghost, projA), /not an active member/)
    })

    let log
    await test('state columns cannot be changed directly, not even with the service connection; location is immutable', async () => {
      log = (await D.checkIn(A, asha, { projectId: projA, ...near })).record.id
      await fail(() => c.query(`UPDATE public.site_attendance_logs SET approval_status='approved' WHERE id=$1`, [log]), /only through site_attendance_transition/)
      await fail(() => c.query(`UPDATE public.site_attendance_logs SET payroll_sync_status='queued' WHERE id=$1`, [log]), /only through|violates check/)
      await fail(() => c.query(`UPDATE public.site_attendance_logs SET geo_status='in_zone', distance_from_site_m=0 WHERE id=$1`, [log]), /cannot change/)
      await fail(() => c.query(`UPDATE public.site_attendance_logs SET profile_id=$2 WHERE id=$1`, [log, ravi]), /cannot change/)
      await fail(() => c.query(`INSERT INTO public.site_attendance_logs (org_id, profile_id, project_id, geo_status, approval_status) VALUES ($1,$2,$3,'no_gps','approved')`, [A, mgr2, projA]), /starts pending/)
      await D.checkOut(A, asha)
    })

    await test('pending attendance can never be queued or synced (function and CHECK constraint)', async () => {
      const r = await D.setSyncStatus(A, owner, log, 'queued'); assert.equal(r.ok, false); assert.match(r.error, /only approved/)
      // Even inside the transition context the CHECK constraint refuses it.
      await c.query('BEGIN')
      await c.query(`SELECT set_config('app.site_attendance_transition','1',true)`)
      await fail(() => c.query(`UPDATE public.site_attendance_logs SET payroll_sync_status='synced' WHERE id=$1`, [log]), /site_attendance_sync_requires_approval/)
      await c.query('ROLLBACK')
    })

    await test('who may decide: a sales executive cannot; a manager can approve a pending record, never their own, and cannot revert', async () => {
      const bySales = await D.decideAttendance(A, ravi, log, 'approved'); assert.equal(bySales.ok, false); assert.equal(bySales.status, 403)
      const mine = (await D.checkIn(A, manager, { projectId: projA, ...near })).record.id; await checkout(A, manager)
      const own = await D.decideAttendance(A, manager, mine, 'approved'); assert.equal(own.ok, false); assert.match(own.error, /own attendance/)
      assert.equal((await D.decideAttendance(A, owner, mine, 'approved')).ok, true, 'an owner can review a manager')
      const rej = await D.decideAttendance(A, manager, log, 'rejected'); assert.equal(rej.ok, false); assert.match(rej.error, /reason/i)
      const ok = await D.decideAttendance(A, manager, log, 'approved'); assert.equal(ok.ok, true); assert.equal(ok.result.webhook_event, 'attendance.approved')
      assert.equal((await state(log)).approval_status, 'approved'); assert.equal((await state(log)).reviewed_by, manager)
      const rev = await D.decideAttendance(A, manager, log, 'rejected', 'wrong site'); assert.equal(rev.ok, false); assert.equal(rev.status, 403); assert.match(rev.error, /owner or admin/)
    })

    await test('revert after payroll: owner reverts with a reason, sync flips to reverted_needs_sync, the reversal event is emitted; re-approval resets it', async () => {
      assert.equal((await D.setSyncStatus(A, owner, log, 'queued')).ok, true)
      assert.equal((await D.setSyncStatus(A, owner, log, 'synced')).ok, true)
      assert.ok((await state(log)).payroll_synced_at)
      const noReason = await D.decideAttendance(A, owner, log, 'pending'); assert.equal(noReason.ok, false); assert.match(noReason.error, /reason/i)
      const rev = await D.decideAttendance(A, owner, log, 'pending', 'approved by mistake')
      assert.equal(rev.ok, true); assert.equal(rev.result.event, 'reverted'); assert.equal(rev.result.webhook_event, 'attendance.reverted')
      assert.equal(rev.result.from_sync_status, 'synced'); assert.equal(rev.result.to_sync_status, 'reverted_needs_sync')
      assert.deepEqual(await state(log).then((s) => [s.approval_status, s.payroll_sync_status]), ['pending', 'reverted_needs_sync'])
      const sync = await D.setSyncStatus(A, owner, log, 'queued'); assert.equal(sync.ok, false, 'a reverted pending record cannot go back to payroll')
      const re = await D.decideAttendance(A, manager, log, 'approved'); assert.equal(re.ok, true, 'pending → approved by a manager')
      assert.deepEqual(await state(log).then((s) => [s.approval_status, s.payroll_sync_status]), ['approved', 'reverted_needs_sync'])
      assert.equal((await D.setSyncStatus(A, owner, log, 'not_synced')).ok, true, 'admin acknowledges the reversal')
      assert.deepEqual(await state(log).then((s) => [s.approval_status, s.payroll_sync_status, s.payroll_synced_at]), ['approved', 'not_synced', null])
    })

    await test('rejected → approved is an admin-only revert; an unsynced revert does not emit a reversal; manager cannot touch it', async () => {
      const id = (await D.checkIn(A, ravi, { projectId: projA, ...far })).record.id; await checkout(A, ravi)
      const rej = await D.decideAttendance(A, manager, id, 'rejected', 'not at site'); assert.equal(rej.ok, true); assert.equal(rej.result.webhook_event, null)
      assert.equal((await D.decideAttendance(A, manager, id, 'approved', 'ok')).ok, false)
      const back = await D.decideAttendance(A, owner, id, 'approved', 'confirmed by phone'); assert.equal(back.ok, true); assert.equal(back.result.event, 'reverted'); assert.equal(back.result.webhook_event, 'attendance.approved')
      const sameAgain = await D.decideAttendance(A, owner, id, 'approved', 'x'); assert.equal(sameAgain.ok, false); assert.equal(sameAgain.status, 409)
    })

    await test('rejected records cannot go to payroll', async () => {
      const id = (await D.checkIn(A, ravi, { projectId: projA, ...near })).record.id; await checkout(A, ravi)
      await D.decideAttendance(A, owner, id, 'rejected', 'duplicate')
      const r = await D.setSyncStatus(A, owner, id, 'queued'); assert.equal(r.ok, false)
      assert.equal((await D.exportableRows(A, {})).ids.includes(id), false)
    })

    await test('the audit trail records check-in, check-out, every decision and every sync change, and cannot be edited or deleted', async () => {
      const ev = (await audit(log)).map((r) => r.event)
      assert.deepEqual(ev, ['check_in', 'check_out', 'approved', 'sync_queued', 'sync_done', 'reverted', 'approved', 'sync_reset'])
      const rev = (await audit(log)).find((r) => r.event === 'reverted'); assert.equal(rev.reason, 'approved by mistake'); assert.equal(rev.to_sync_status, 'reverted_needs_sync')
      await fail(() => c.query(`UPDATE public.site_attendance_audit_logs SET reason='x' WHERE log_id=$1`, [log]), /append-only/)
      await fail(() => c.query(`DELETE FROM public.site_attendance_audit_logs WHERE log_id=$1`, [log]), /append-only/)
      const trail = await D.auditTrail(A, log); assert.equal(trail.length, ev.length); assert.ok(trail.some((t) => t.actor_name))
    })

    await test('cross-tenant: another workspace cannot read, decide, sync or export this workspace’s records', async () => {
      assert.equal(await D.getAttendance(B, log), null)
      const d = await D.decideAttendance(B, bOwner, log, 'rejected', 'x'); assert.equal(d.ok, false); assert.equal(d.status, 404)
      const s = await D.setSyncStatus(B, bOwner, log, 'queued'); assert.equal(s.ok, false)
      const wrongActor = await D.decideAttendance(A, bOwner, log, 'rejected', 'x'); assert.equal(wrongActor.ok, false); assert.equal(wrongActor.status, 403)
      assert.equal((await D.listAttendance(B, { scope: 'org' })).length, 0)
      assert.equal((await D.exportableRows(B, { includeSent: true })).rows.length, 0)
      assert.equal((await D.auditTrail(B, log)).length, 0)
    })

    await test('manager scope: team members only when they are in a team, everyone when they are in none; owners see all', async () => {
      assert.equal(await D.reviewScopeFor(A, 'manager', manager).then((s) => s), 'org', 'no team yet → whole workspace')
      const team = (await one(`INSERT INTO public.teams (org_id, name) VALUES ($1,$2) RETURNING id`, [A, `North ${RUN}`])).id
      await c.query(`INSERT INTO public.team_members (org_id, team_id, profile_id) VALUES ($1,$2,$3),($1,$2,$4)`, [A, team, manager, asha])
      const scope = await D.reviewScopeFor(A, 'manager', manager)
      assert.deepEqual([...scope.profileIds].sort(), [manager, asha].sort())
      const seen = new Set((await D.listAttendance(A, { scope, limit: 500 })).map((r) => r.profile_id))
      assert.ok(seen.has(asha)); assert.ok(!seen.has(ravi), 'a manager does not see another team’s people')
      assert.equal(await D.reviewScopeFor(A, 'owner', owner), 'org')
      assert.ok((await D.listAttendance(A, { scope: 'org', limit: 500 })).some((r) => r.profile_id === ravi))
    })

    await test('export: approved, checked-out, unsent records only; pending/rejected never; payroll settings round-trip with validation', async () => {
      const pend = (await D.checkIn(A, mgr2, { projectId: projA, ...near })).record.id; await checkout(A, mgr2)
      const { ids } = await D.exportableRows(A, {})
      assert.ok(!ids.includes(pend)); assert.ok(ids.includes(log))
      const rows = (await D.exportableRows(A, {})).rows; assert.ok(rows.every((r) => r.syncStatus === 'not_synced'))
      assert.equal((await D.getPayrollConfig(A)).provider, 'none')
      const saved = await D.savePayrollConfig(A, { provider: 'keka', employeeIdField: 'phone', webhookEnabled: false, timezone: 'Not/AZone' })
      assert.equal(saved.provider, 'keka'); assert.equal(saved.employeeIdField, 'phone'); assert.equal(saved.webhookEnabled, false); assert.equal(saved.timezone, 'Asia/Kolkata', 'a bad time zone is ignored')
      assert.equal((await D.getPayrollConfig(B)).provider, 'none', 'another workspace is unaffected')
      await fail(() => c.query(`UPDATE public.org_settings SET payroll = $2::jsonb WHERE org_id=$1`, [A, JSON.stringify({ pad: 'x'.repeat(5000) })]), /check constraint/)
    })
  } finally {
    await c.query('DELETE FROM public.organisations WHERE slug LIKE $1', [`p93%-${RUN}`]).catch((e) => console.error('cleanup', e.message))
    await c.query('DELETE FROM auth.users WHERE email LIKE $1', [`p93-%-${RUN}@repx.test`]).catch(() => {})
    await c.end()
  }
  console.log(`\nP93 passed: ${passed}`)
}
main().catch((e) => { console.error(e); process.exit(1) })
