// tests/db-integration/p80-morning-report.test.mjs — the 08:01 IST morning report reaches the e-mail provider even when
// pg_cron and the job worker are not set up (Mumbai production, Dec 2026): Vercel Cron calls /api/cron/morning-report,
// which queues email.daily_reports (same dedupe key as pg_cron: never twice a day) and runs it; the report is handed to
// Resend (stubbed at the network edge). Also: the route fails closed, and regrow_install_schedules() restores every
// pg_cron schedule (migration 20260136).
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) { console.error('FATAL: Supabase env required.'); process.exit(1) }
const RUN = crypto.randomBytes(4).toString('hex')
const SECRET = crypto.randomBytes(24).toString('hex')
Object.assign(process.env, {
  CRON_SECRET: SECRET, EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_test_' + RUN,
  EMAIL_FROM_ADDRESS: 'reports@repx-mail-check.com', NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
})
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }

// Resend, stubbed at the network edge: everything else (Supabase) goes through.
const sent = []
const realFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.url
  if (url.startsWith('https://api.resend.com/')) {
    sent.push({ auth: init.headers.Authorization ?? init.headers.authorization, body: JSON.parse(init.body) })
    return new Response(JSON.stringify({ id: `re_${sent.length}` }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return realFetch(input, init)
}

async function main() {
  if (!globalThis.WebSocket) globalThis.WebSocket = class UnusedRealtimeTransport {}
  const jiti = createJiti(import.meta.url, { alias: { '@': root } })
  const route = await jiti.import(path.join(root, 'app/api/cron/[task]/route.ts'))
  const C = await jiti.import(path.join(root, 'lib/jobs/cron-fallback.ts'))
  const { createServiceClient } = await jiti.import(path.join(root, 'lib/supabase/server.ts'))
  const pg = await import('pg')
  const db = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await db.connect()
  const one = async (s, p) => (await db.query(s, p)).rows[0]
  const service = createServiceClient()
  const call = (task, auth = `Bearer ${SECRET}`) => route.GET(new Request(`http://localhost/api/cron/${task}`, { headers: auth ? { authorization: auth } : {} }), { params: Promise.resolve({ task }) })

  console.log('P80 — MORNING REPORT REACHES RESEND (20260136, /api/cron)')
  const email = `p80-${RUN}@repx-mail-check.com`
  const { data: au, error: auErr } = await service.auth.admin.createUser({ email, password: `Pw-${RUN}-Xy9!long`, email_confirm: true, user_metadata: { full_name: 'Owner P80' } })
  if (auErr) throw auErr
  const owner = (await one('SELECT id FROM public.profiles WHERE auth_user_id=$1', [au.user.id])).id
  const org = (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [`Morning ${RUN}`, `morning-${RUN}`])).id
  await db.query(`INSERT INTO public.org_members (org_id, profile_id, role) VALUES ($1,$2,'owner')`, [org, owner])
  await db.query(`INSERT INTO public.leads_all (org_id, name, phone) VALUES ($1,'Buyer P80','+919000080001')`, [org])
  const key = `email.daily_reports:${C.istDayKey()}`
  await db.query('DELETE FROM public.scheduled_jobs WHERE dedupe_key=$1', [key])

  try {
    await test('the IST day key matches the SQL schedule (to_char(now() AT TIME ZONE Asia/Kolkata))', async () => {
      const sqlKey = (await one(`SELECT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD') AS d`)).d
      assert.equal(C.istDayKey(), sqlKey)
      assert.equal(C.istDayKey(new Date('2026-12-09T18:31:00Z')), '20261210', '00:01 IST is already the next day')
    })

    await test('fails closed: no secret, wrong secret, unknown task', async () => {
      assert.equal((await call('morning-report', null)).status, 401)
      assert.equal((await call('morning-report', 'Bearer nope')).status, 401)
      assert.equal((await call('rm-rf')).status, 404)
      const saved = process.env.CRON_SECRET; delete process.env.CRON_SECRET
      assert.equal((await call('morning-report')).status, 503)
      process.env.CRON_SECRET = saved
      assert.equal(await one('SELECT 1 AS x FROM public.scheduled_jobs WHERE dedupe_key=$1', [key]), undefined, 'nothing queued')
    })

    await test('Vercel Cron at 02:31 UTC: the report is queued, run and handed to Resend for the owner', async () => {
      // A backlog older than the report (what the missing worker leaves behind) must not push it past the run limit.
      await db.query(`INSERT INTO public.scheduled_jobs (kind, payload, run_at, dedupe_key)
        SELECT 'test_backlog.p_eighty', '{}'::jsonb, now() - interval '1 hour', 'p80-backlog-${RUN}-' || g FROM generate_series(1, 260) g`)
      const res = await call('morning-report')
      const body = await res.json()
      assert.equal(res.status, 200, JSON.stringify(body)); assert.equal(body.queued, true); assert.ok(body.done >= 1)
      assert.equal((await one('SELECT status FROM public.scheduled_jobs WHERE dedupe_key=$1', [key])).status, 'done')
      const log = await one(`SELECT status FROM public.customer_email_log WHERE org_id=$1 AND kind='daily_manager'`, [org])
      assert.ok(log, 'the report was queued for the owner')
      const mine = sent.filter((s) => [].concat(s.body.to).includes(email))
      assert.equal(mine.length, 1, 'one e-mail to the owner reached Resend')
      assert.equal(mine[0].auth, `Bearer re_test_${RUN}`)
      assert.equal(mine[0].body.from.includes('reports@repx-mail-check.com'), true)
      assert.match(mine[0].body.subject, /\S/)
      assert.match(mine[0].body.html, /Morning|today|day/i)
    })

    await test('a second scheduler the same day (pg_cron, a retry) sends nothing more', async () => {
      const toOwner = () => sent.filter((s) => [].concat(s.body.to).includes(email)).length
      const before = toOwner() // other workspaces' queued mail may legitimately drain on any run; the owner must get exactly one
      const body = await (await call('morning-report')).json()
      assert.equal(body.queued, false)
      await db.query(`SELECT public.enqueue_job('email.daily_reports', '{}'::jsonb, NULL, now(), 'email.daily_reports:' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD'))`)
      assert.equal(Number((await one('SELECT count(*) AS n FROM public.scheduled_jobs WHERE dedupe_key=$1', [key])).n), 1)
      assert.equal(toOwner(), before)
      assert.equal(before, 1)
    })

    await test('vercel.json runs the morning report at 02:31 UTC (08:01 IST) and the brief at 15:31 UTC', () => {
      const v = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'))
      assert.deepEqual(v.crons, [{ path: '/api/cron/morning-report', schedule: '31 2 * * *' }, { path: '/api/cron/executive-brief', schedule: '31 15 * * *' }])
    })

    await test('regrow_install_schedules(): every schedule from earlier migrations, idempotent, service_role only', async () => {
      for (const role of ['anon', 'authenticated']) assert.equal((await one(`SELECT has_function_privilege($1, 'public.regrow_install_schedules()', 'EXECUTE') AS ok`, [role])).ok, false)
      const named = new Set()
      for (const f of fs.readdirSync(path.join(root, 'supabase/migrations'))) {
        if (f >= '20260136') continue
        for (const m of fs.readFileSync(path.join(root, 'supabase/migrations', f), 'utf8').matchAll(/cron\.schedule\('([a-z-]+)'/g)) named.add(m[1])
      }
      const mig = fs.readFileSync(path.join(root, 'supabase/migrations/20260136_reinstall_schedules.sql'), 'utf8')
      for (const n of named) assert.match(mig, new RegExp(`\\('${n}',`), `20260136 restores ${n}`)
      const hasCron = !!(await one(`SELECT 1 AS x FROM pg_extension WHERE extname='pg_cron'`))
      const n1 = (await one('SELECT public.regrow_install_schedules() AS n')).n
      const n2 = (await one('SELECT public.regrow_install_schedules() AS n')).n
      if (hasCron) {
        assert.equal(n1, named.size); assert.equal(n2, named.size)
        const jobs = (await db.query(`SELECT jobname, schedule FROM cron.job WHERE jobname = ANY($1)`, [[...named]])).rows
        assert.equal(jobs.length, named.size, 'each once, however often it runs')
        assert.equal(jobs.find((j) => j.jobname === 'regrow-daily-reports').schedule, '31 2 * * *')
      } else {
        assert.equal(n1, 0)
      }
    })
  } finally {
    await db.query(`DELETE FROM public.scheduled_jobs WHERE kind='test_backlog.p_eighty'`).catch(() => {})
    await db.query('DELETE FROM public.organisations WHERE id=$1', [org]).catch(() => {})
    await service.auth.admin.deleteUser(au.user.id).catch(() => {})
    await db.end()
    globalThis.fetch = realFetch
  }
  console.log(`\nP80 — ${passed} checks passed`)
}

main().catch((e) => { console.error(e); process.exit(1) })
