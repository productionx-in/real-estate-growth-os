// tests/db-integration/p91-rio-moments-phase2.test.mjs — Rio Moments phase 2 (migration 20260148) against a real database:
// the widened key shapes, a verified achievement unlock becomes a P1 celebration shown exactly once, a person never sees
// another person's unlock or someone else's reminders, read-only and post-sales members get no pipeline moments, due
// follow-ups only count leads the person may see, and the nudge mute is separate from the full mute.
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
  const M = await jiti.import(path.join(root, 'lib/rio/moments.ts'))
  const sdb = createServiceClient()
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (sql, args) => (await c.query(sql, args)).rows[0]
  console.log('P91 — RIO MOMENTS PHASE 2 (verified celebrations, own-data nudges, roles, idempotency)')

  const mkUser = async (label) => {
    const id = crypto.randomUUID()
    await c.query(`INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud)
      VALUES ($1, '00000000-0000-0000-0000-000000000000', $2, 'x', now(), '{"provider":"email"}', '{}', now(), now(), 'authenticated', 'authenticated')`, [id, `p91-${label}-${RUN}@repx.test`])
    const p = await one('SELECT id FROM public.profiles WHERE auth_user_id = $1', [id])
    return p ? p.id : (await one('INSERT INTO public.profiles (auth_user_id, full_name) VALUES ($1, $2) RETURNING id', [id, label])).id
  }
  const org = (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Rio2 ${RUN}`, `p91-${RUN}`])).id
  const asha = await mkUser('asha'), ravi = await mkUser('ravi'), rita = await mkUser('rita'), sam = await mkUser('sam')
  await c.query(`INSERT INTO public.org_members (org_id, profile_id, role, status) VALUES ($1,$2,'sales_exec','active'),($1,$3,'sales_exec','active'),($1,$4,'readonly','active'),($1,$5,'post_sales','active')`, [org, asha, ravi, rita, sam])
  const as = (profileId, role, fullName) => ({ orgId: org, profileId, fullName, role })
  const ASHA = as(asha, 'sales_exec', 'Asha Rao'), RITA = as(rita, 'readonly', 'Rita Das'), SAM = as(sam, 'post_sales', 'Sam Roy')
  const unlock = (profileId, key, title) => c.query(`INSERT INTO public.achievement_unlocks (org_id, profile_id, key, window_start, title, xp, unlocked_at) VALUES ($1,$2,$3,'2000-01-01',$4,75,now())`, [org, profileId, key, title])
  const kinds = async (who) => (await S.momentsFor(sdb, who)).map((m) => m.kind)

  try {
    await test('the migration widens keys: digits, long keys and the nudge mute fit; junk and over-long periods do not', async () => {
      const ins = (key, period) => c.query(`INSERT INTO public.rio_moment_deliveries (org_id, profile_id, moment_key, period_key) VALUES ($1,$2,$3,$4)`, [org, ravi, key, period])
      await ins('ach_first_close', '2000-01-01'); await ins('prog_closed_week_75', '2026-12-07'); await ins('*n', 'once')
      await assert.rejects(() => ins('Bad Key', 'once'), /check constraint/)
      await assert.rejects(() => ins('ach_x', 'p'.repeat(41)), /check constraint/)
      await assert.rejects(() => ins('x'.repeat(81), 'once'), /check constraint/)
      await c.query(`DELETE FROM public.rio_moment_deliveries WHERE org_id=$1 AND profile_id=$2`, [org, ravi])
    })

    await test('a verified unlock is the first thing due (P1), with the stored title and rule; it is shown once across tabs', async () => {
      await unlock(asha, 'first_close', 'First booking')
      const [m] = await S.momentsFor(sdb, ASHA)
      assert.equal(m.kind, 'achievement'); assert.equal(m.priority, 1); assert.equal(m.key, 'ach_first_close'); assert.equal(m.headline, 'First booking')
      assert.equal(m.facts.find((f) => f.label === 'Milestone').value, '1 deals closed'); assert.match(m.body, /Asha/)
      const [a, b] = await Promise.all([S.recordShown(sdb, { ...ASHA, key: m.key }), S.recordShown(sdb, { ...ASHA, key: m.key })])
      assert.deepEqual([a.ok, b.ok], [true, true]); assert.equal([a, b].filter((x) => x.fresh).length, 1, 'exactly one tab wins')
      assert.ok(!(await S.momentsFor(sdb, ASHA)).some((x) => x.key === 'ach_first_close'), 'never replayed')
      assert.equal((await one(`SELECT period_key FROM public.rio_moment_deliveries WHERE org_id=$1 AND profile_id=$2 AND moment_key='ach_first_close'`, [org, asha])).period_key, '2000-01-01')
    })

    await test('dismissing records it on the caller’s own row only; a browser cannot report a moment that is not due', async () => {
      assert.equal(await S.recordOutcome(sdb, { orgId: org, profileId: asha, key: 'ach_first_close', action: 'dismissed' }), true)
      assert.ok((await one(`SELECT dismissed_at FROM public.rio_moment_deliveries WHERE org_id=$1 AND profile_id=$2 AND moment_key='ach_first_close'`, [org, asha])).dismissed_at)
      const fake = await S.recordShown(sdb, { ...ASHA, key: 'ach_made_up' })
      assert.deepEqual(fake, { ok: true, fresh: false })
      assert.equal((await one(`SELECT count(*)::int n FROM public.rio_moment_deliveries WHERE org_id=$1 AND moment_key='ach_made_up'`, [org])).n, 0)
      assert.equal((await S.recordShown(sdb, { ...ASHA, key: 'not a key' })).ok, false)
    })

    await test('people see only their own unlocks; read-only and post-sales members get no celebration even with one on file', async () => {
      await unlock(ravi, 'first_visit', 'First site visit'); await unlock(rita, 'first_visit', 'First site visit'); await unlock(sam, 'first_visit', 'First site visit')
      assert.ok(!(await S.momentsFor(sdb, ASHA)).some((m) => m.key === 'ach_first_visit'), 'Ravi’s unlock is not Asha’s')
      assert.ok((await S.momentsFor(sdb, as(ravi, 'sales_exec', 'Ravi Nair'))).some((m) => m.key === 'ach_first_visit'))
      for (const who of [RITA, SAM]) assert.ok(!(await kinds(who)).some((k) => ['achievement', 'progress', 'reminder'].includes(k)), who.role)
    })

    await test('a due follow-up reminder counts only the caller’s tasks on leads the caller may see', async () => {
      const lead = async (assignee) => (await one(`INSERT INTO public.leads (org_id, name, phone, source, assigned_to) VALUES ($1,$2,$3,'website',$4) RETURNING id`, [org, 'L' + crypto.randomBytes(2).toString('hex'), `+9190001${Math.floor(Math.random() * 90000 + 10000)}`, assignee])).id
      const mine = await lead(asha), theirs = await lead(ravi)
      const task = (leadId, who) => c.query(`INSERT INTO public.lead_tasks (org_id, lead_id, assigned_to, due_at) VALUES ($1,$2,$3, now() - interval '2 hours')`, [org, leadId, who])
      await task(mine, asha); await task(theirs, ravi)
      const r = (await S.momentsFor(sdb, ASHA)).find((m) => m.key === 'due_followups')
      assert.ok(r, 'a reminder is due'); assert.equal(r.title, '1 follow-up is due'); assert.equal(r.kind, 'reminder')
      assert.doesNotMatch(`${r.title} ${r.body}`, /L[0-9a-f]{4}|\+91/, 'no lead names or numbers')
      assert.ok(!(await kinds(RITA)).includes('reminder')); assert.ok(!(await kinds(SAM)).includes('reminder'))
    })

    await test('the personal nudge mute hides reminders only; the full mute hides everything; the workspace switches work', async () => {
      assert.equal(await S.setMuted(sdb, org, asha, true, '*n'), true)
      assert.ok(!(await kinds(ASHA)).includes('reminder'))
      assert.equal(await S.isMuted(sdb, org, asha, '*n'), true); assert.equal(await S.isMuted(sdb, org, asha), false)
      assert.equal(await S.setMuted(sdb, org, asha, false, '*n'), true)
      assert.ok((await kinds(ASHA)).includes('reminder'))
      await S.saveRioSettings(sdb, org, asha, { nudges: false })
      assert.ok(!(await kinds(ASHA)).includes('reminder'))
      await S.saveRioSettings(sdb, org, asha, { nudges: true, celebrations: false })
      assert.ok(!(await S.momentsFor(sdb, as(ravi, 'sales_exec', 'Ravi Nair'))).some((m) => m.kind === 'achievement'))
      await S.saveRioSettings(sdb, org, asha, { celebrations: true })
      assert.equal(await S.setMuted(sdb, org, asha, true), true)
      assert.deepEqual(await S.momentsFor(sdb, ASHA), [])
      assert.deepEqual(M.momentSettingsFrom((await sdb.from('org_settings').select('rio').eq('org_id', org).maybeSingle()).data?.rio), { moments: true, daily: true, celebrations: true, nudges: true })
    })

    await test('another workspace’s rows never leak: an unlock in this workspace is invisible from a different one', async () => {
      const other = (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Rio2b ${RUN}`, `p91b-${RUN}`])).id
      await c.query(`INSERT INTO public.org_members (org_id, profile_id, role, status) VALUES ($1,$2,'sales_exec','active')`, [other, ravi])
      const list = await S.momentsFor(sdb, { orgId: other, profileId: ravi, fullName: 'Ravi Nair', role: 'sales_exec' })
      assert.ok(!list.some((m) => m.kind === 'achievement' || m.kind === 'reminder'))
    })
  } finally {
    await c.query('DELETE FROM public.organisations WHERE slug LIKE $1', [`p91%-${RUN}`]).catch(() => {})
    await c.query('DELETE FROM auth.users WHERE email LIKE $1', [`p91-%-${RUN}@repx.test`]).catch(() => {})
    await c.end()
  }
  console.log(`\nP91 passed: ${passed}`)
}
main().catch((e) => { console.error(e); process.exit(1) })
