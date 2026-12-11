// tests/db-integration/p90-rio-moments.test.mjs — Rio Moments (migration 20260147) against a real database: the table is
// server-only, a delivery belongs to a member of that workspace and never moves, the unique key makes "shown" idempotent
// (two tabs, one winner), dismissals and the personal mute are per person and per workspace, the workspace switch lives in
// org_settings.rio, and one workspace's people never see another's rows.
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
  const S = await jiti.import(path.join(root, 'lib/rio/moments-server.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (sql, args) => (await c.query(sql, args)).rows[0]
  console.log('P90 — RIO MOMENTS (server-only table, member guard, idempotent shown, mute, switches)')

  const mkUser = async (label) => {
    const id = crypto.randomUUID()
    await c.query(`INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud)
      VALUES ($1, '00000000-0000-0000-0000-000000000000', $2, 'x', now(), '{"provider":"email"}', '{}', now(), now(), 'authenticated', 'authenticated')`, [id, `p90-${label}-${RUN}@repx.test`])
    const p = await one('SELECT id FROM public.profiles WHERE auth_user_id = $1', [id])
    return p ? p.id : (await one('INSERT INTO public.profiles (auth_user_id, full_name) VALUES ($1, $2) RETURNING id', [id, label])).id
  }
  const mkOrg = async (t) => (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Rio ${t} ${RUN}`, `p90${t}-${RUN}`])).id
  const orgA = await mkOrg('a'), orgB = await mkOrg('b')
  const asha = await mkUser('asha'), ravi = await mkUser('ravi')
  await c.query(`INSERT INTO public.org_members (org_id, profile_id, role, status) VALUES ($1,$2,'sales_exec','active'),($1,$3,'sales_exec','active')`, [orgA, asha, ravi])
  const who = { orgId: orgA, profileId: asha, fullName: 'Asha Rao', role: 'sales_exec' }

  try {
    await test('the table is server-only: no anon/authenticated privilege, RLS on', async () => {
      for (const role of ['anon', 'authenticated']) for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE'])
        assert.equal((await one(`SELECT has_table_privilege($1, 'public.rio_moment_deliveries', $2) p`, [role, priv])).p, false, `${role} ${priv}`)
      assert.equal((await one(`SELECT relrowsecurity r FROM pg_class WHERE oid = 'public.rio_moment_deliveries'::regclass`)).r, true)
    })

    await test('a new member is due the first-login introduction; showing it is idempotent (one winner)', async () => {
      const m = await S.momentFor(sdb, who)
      assert.equal(m.key, 'first_login'); assert.equal(m.periodKey, 'once')
      const [a, b] = await Promise.all([S.recordShown(sdb, { ...who, key: 'first_login' }), S.recordShown(sdb, { ...who, key: 'first_login' })])
      assert.deepEqual([a.fresh, b.fresh].sort(), [false, true])
      assert.equal((await one(`SELECT count(*)::int n FROM public.rio_moment_deliveries WHERE org_id=$1 AND profile_id=$2 AND moment_key='first_login'`, [orgA, asha])).n, 1)
    })

    await test('after the introduction the same day shows no daily greeting; a moment that is not due is refused', async () => {
      assert.equal(await S.momentFor(sdb, who), null)
      const r = await S.recordShown(sdb, { ...who, key: 'daily_greeting' })
      assert.equal(r.ok, true); assert.equal(r.fresh, false)
      assert.equal(await S.recordShown(sdb, { ...who, key: 'not_a_moment' }).then((x) => x.ok), false)
    })

    await test('tomorrow a daily greeting is due, once; dismissal and action are recorded on the caller’s own row', async () => {
      const tomorrow = new Date(Date.now() + 36 * 3600_000)
      const m = await S.momentFor(sdb, { ...who, now: tomorrow })
      assert.equal(m.key, 'daily_greeting')
      assert.equal((await S.recordShown(sdb, { ...who, key: 'daily_greeting', now: tomorrow })).fresh, true)
      assert.equal((await S.recordShown(sdb, { ...who, key: 'daily_greeting', now: tomorrow })).fresh, false)
      assert.equal(await S.momentFor(sdb, { ...who, now: tomorrow }), null)
      assert.equal(await S.recordOutcome(sdb, { orgId: orgA, profileId: asha, key: 'daily_greeting', action: 'dismissed', now: tomorrow }), true)
      const row = await one(`SELECT dismissed_at FROM public.rio_moment_deliveries WHERE org_id=$1 AND profile_id=$2 AND moment_key='daily_greeting'`, [orgA, asha])
      assert.ok(row.dismissed_at)
      // another person's row is untouched
      assert.equal((await one(`SELECT count(*)::int n FROM public.rio_moment_deliveries WHERE profile_id=$1`, [ravi])).n, 0)
    })

    await test('a delivery needs a member of that workspace and its identity cannot change', async () => {
      await assert.rejects(() => c.query(`INSERT INTO public.rio_moment_deliveries (org_id, profile_id, moment_key, period_key) VALUES ($1,$2,'first_login','once')`, [orgB, asha]), /not a member of this workspace/)
      await assert.rejects(() => c.query(`UPDATE public.rio_moment_deliveries SET org_id = $1 WHERE org_id = $2 AND profile_id = $3 AND moment_key = 'first_login'`, [orgB, orgA, asha]), /cannot change/)
      await assert.rejects(() => c.query(`UPDATE public.rio_moment_deliveries SET period_key = 'x' WHERE org_id = $1 AND profile_id = $2 AND moment_key = 'first_login'`, [orgA, asha]), /cannot change/)
    })

    await test('workspaces are separate: another workspace’s member sees their own state, not Asha’s', async () => {
      await c.query(`INSERT INTO public.org_members (org_id, profile_id, role, status) VALUES ($1,$2,'sales_exec','active')`, [orgB, asha])
      const m = await S.momentFor(sdb, { ...who, orgId: orgB })
      assert.equal(m.key, 'first_login', 'a different workspace introduces Rio again')
    })

    await test('the personal mute hides everything for that person only, and unmuting restores it', async () => {
      assert.equal(await S.setMuted(sdb, orgA, ravi, true), true)
      assert.equal(await S.isMuted(sdb, orgA, ravi), true); assert.equal(await S.isMuted(sdb, orgA, asha), false)
      assert.equal(await S.momentFor(sdb, { orgId: orgA, profileId: ravi, fullName: 'Ravi', role: 'sales_exec' }), null)
      assert.equal(await S.setMuted(sdb, orgA, ravi, true), true, 'muting twice is fine')
      assert.equal(await S.setMuted(sdb, orgA, ravi, false), true)
      assert.equal((await S.momentFor(sdb, { orgId: orgA, profileId: ravi, fullName: 'Ravi', role: 'sales_exec' })).key, 'first_login')
    })

    await test('the workspace switches are stored in org_settings.rio, default on, and turn greetings off for everyone', async () => {
      assert.deepEqual(await S.readRioSettings(sdb, orgA), { moments: true, daily: true, celebrations: true, nudges: true })
      assert.deepEqual(await S.saveRioSettings(sdb, orgA, asha, { moments: false }), { moments: false, daily: true, celebrations: true, nudges: true })
      assert.equal(await S.momentFor(sdb, { orgId: orgA, profileId: ravi, fullName: 'Ravi', role: 'sales_exec' }), null)
      assert.deepEqual(await S.readRioSettings(sdb, orgB), { moments: true, daily: true, celebrations: true, nudges: true }, 'another workspace is unaffected')
      await S.saveRioSettings(sdb, orgA, asha, { moments: true, daily: false })
      assert.equal((await S.momentFor(sdb, { orgId: orgA, profileId: ravi, fullName: 'Ravi', role: 'sales_exec' })).key, 'first_login', 'introductions stay on when only the daily hello is off')
    })
  } finally {
    await c.query(`DELETE FROM public.organisations WHERE id = ANY($1)`, [[orgA, orgB]]).catch(() => {})
    await c.query(`DELETE FROM auth.users WHERE email LIKE $1`, [`p90-%-${RUN}@repx.test`]).catch(() => {})
    await c.end()
  }
  console.log(`\nP90 passed (${passed}).`)
}
main().catch((e) => { console.error(e); process.exit(1) })
