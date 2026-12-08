// tests/db-integration/p77-billing-plan-requests.test.mjs — choosing a plan is a request (migration 20260133):
// the workspace keeps its current plan, seats and limits until the invoice is paid or RE staff approve; only the
// owner/admin can request or cancel; only the Platform Owner or finance can decide; every decision is audited.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) { console.error('FATAL: Supabase env required (URL, anon and service keys).'); process.exit(1) }
const RUN = crypto.randomBytes(4).toString('hex')
const PASSWORD = 'Plan-Req-' + crypto.randomBytes(8).toString('hex')
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }
const opts = { auth: { persistSession: false, autoRefreshToken: false } }

async function main() {
  if (!globalThis.WebSocket) globalThis.WebSocket = class UnusedRealtimeTransport {}
  const jiti = createJiti(import.meta.url, { alias: { '@': root } })
  const billing = await jiti.import(path.join(root, 'lib/dal/billing.ts'))
  const access = await jiti.import(path.join(root, 'lib/billing/access.ts'))
  const requests = await jiti.import(path.join(root, 'lib/dal/plan-requests.ts'))
  const service = createClient(SUPABASE_URL, SERVICE_KEY, opts)
  const pg = await import('pg')
  const db = new (pg.default || pg).Client({ connectionString: DATABASE_URL })
  await db.connect()
  const one = async (s, p) => (await db.query(s, p)).rows[0]
  const authIds = [], orgs = []

  const mkUser = async (label) => {
    const { data, error } = await service.auth.admin.createUser({ email: `${label}-${RUN}@repx.test`, password: PASSWORD, email_confirm: true, user_metadata: { full_name: label } })
    if (error) throw error
    authIds.push(data.user.id)
    const profile = (await one('SELECT id FROM public.profiles WHERE auth_user_id=$1', [data.user.id])).id
    return { id: data.user.id, profile, email: `${label}-${RUN}@repx.test` }
  }
  const mkOrg = async (name) => {
    const id = (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1,$2,'developer') RETURNING id`, [name, `${name.toLowerCase()}-${RUN}`])).id
    orgs.push(id); return id
  }
  const sub = (org) => one('SELECT * FROM public.org_subscriptions WHERE org_id=$1', [org])
  const inv = (id) => one('SELECT * FROM public.org_subscription_invoices WHERE id=$1', [id])

  console.log('P77 — PLAN REQUESTS')
  try {
    const owner = await mkUser('owner'), agent = await mkUser('agent'), finance = await mkUser('finance'), support = await mkUser('support')
    await db.query(`INSERT INTO public.platform_users (user_id, role) VALUES ($1,'finance_admin'), ($2,'support_agent')`, [finance.id, support.id])
    // One free trial per person (billing_start_trial), so each workspace has its own owner.
    const ownerB = await mkUser('ownerb'), ownerC = await mkUser('ownerc')
    const orgA = await mkOrg('Reqco'), orgB = await mkOrg('Rejco'), orgC = await mkOrg('Paidco')
    for (const [o, u] of [[orgA, owner], [orgB, ownerB], [orgC, ownerC]]) await db.query(`INSERT INTO public.org_members (org_id, profile_id, role) VALUES ($1,$2,'owner')`, [o, u.profile])
    await db.query(`INSERT INTO public.org_members (org_id, profile_id, role) VALUES ($1,$2,'sales_exec')`, [orgA, agent.profile])
    for (const [o, u] of [[orgA, owner], [orgB, ownerB], [orgC, ownerC]]) assert.equal((await billing.runBillingAction(o, u.profile, { action: 'trial', plan: 'leads' })).success, true)

    let requestA
    await test('requesting a plan leaves the trial plan, seats and limits unchanged and records one pending request', async () => {
      const before = await sub(orgA)
      const r = await billing.runBillingAction(orgA, owner.profile, { action: 'plan', plan: 'leads', cycle: 'annual' })
      assert.equal(r.success, true)
      requestA = r.data.id
      const after = await sub(orgA)
      assert.deepEqual(
        [after.status, after.plan_version_id, after.plan_tier, after.included_seats, after.billing_cycle, String(after.current_period_end)],
        [before.status, before.plan_version_id, before.plan_tier, before.included_seats, before.billing_cycle, String(before.current_period_end)],
        'nothing that grants access changed')
      assert.equal(after.pending_invoice_id, requestA)
      assert.equal(after.pending_billing_cycle, 'annual')
      assert.equal((await inv(requestA)).status, 'issued', 'a Due invoice')
      const o = await billing.getBillingOverview(orgA)
      assert.equal(o.pendingRequest?.invoiceId, requestA)
      assert.equal(o.subscription.includedSeats, 5, 'the page still shows the trial seats')
    })

    await test('choosing again replaces the request: never two unpaid plan invoices', async () => {
      const again = await billing.runBillingAction(orgA, owner.profile, { action: 'plan', plan: 'leads', cycle: 'monthly' })
      assert.equal((await inv(requestA)).status, 'void')
      requestA = again.data.id
      const open = await one(`SELECT count(*)::int n FROM public.org_subscription_invoices WHERE org_id=$1 AND invoice_type='subscription' AND status='issued'`, [orgA])
      assert.equal(open.n, 1)
      assert.equal((await sub(orgA)).pending_invoice_id, requestA)
    })

    await test('non-admins: an agent has no billing role, and signed-in users cannot call the billing functions', async () => {
      assert.equal(await access.billingRoleFor(orgA, agent.profile), null)
      assert.ok(await access.billingRoleFor(orgA, owner.profile))
      const c = createClient(SUPABASE_URL, ANON_KEY, opts)
      await c.auth.signInWithPassword({ email: agent.email, password: PASSWORD })
      for (const [fn, args] of [
        ['billing_issue_plan_invoice', { p_org: orgA, p_plan_code: 'leads', p_cycle: 'monthly', p_actor_profile: agent.profile }],
        ['billing_cancel_plan_request', { p_org: orgA, p_actor_profile: agent.profile }],
        ['billing_staff_decide_plan_request', { p_invoice: requestA, p_staff_user: agent.id, p_decision: 'credit' }],
      ]) {
        const { error } = await c.rpc(fn, args)
        assert.ok(error, `${fn} must be refused`)
      }
      assert.equal((await sub(orgA)).status, 'trial')
    })

    await test('only the Platform Owner or finance can decide; support staff and customers are refused', async () => {
      const r = await requests.decidePlanRequest({ invoiceId: requestA, staffUserId: support.id, decision: 'credit' })
      assert.deepEqual([r.success, r.status], [false, 403])
      const r2 = await requests.decidePlanRequest({ invoiceId: requestA, staffUserId: owner.id, decision: 'credit' })
      assert.deepEqual([r2.success, r2.status], [false, 403])
      assert.equal((await sub(orgA)).status, 'trial')
    })

    await test('the Console lists open requests with the current and requested plan', async () => {
      const rows = await requests.listPlanRequests()
      const a = rows.find((x) => x.invoiceId === requestA)
      assert.ok(a, 'listed')
      assert.equal(a.orgId, orgA); assert.equal(a.cycle, 'monthly'); assert.equal(a.currentStatus, 'trial')
      assert.equal((await requests.listPlanRequests(orgB)).length, 0, 'scoped to one workspace when asked')
    })

    await test('approve on credit: the plan activates now (10 seats), the invoice stays Due, both audit logs written', async () => {
      const r = await requests.decidePlanRequest({ invoiceId: requestA, staffUserId: finance.id, decision: 'credit', note: 'PO received' })
      assert.equal(r.success, true)
      const s = await sub(orgA)
      assert.deepEqual([s.status, s.included_seats, s.billing_cycle, s.pending_invoice_id], ['active', 10, 'monthly', null])
      assert.equal((await inv(requestA)).status, 'issued')
      assert.ok(await one(`SELECT 1 FROM public.org_audit_logs WHERE org_id=$1 AND action='billing.plan_request_credit'`, [orgA]))
      assert.ok(await one(`SELECT 1 FROM public.platform_audit_logs WHERE actor_user_id=$1 AND action='billing.plan_request_credit' AND target_entity_id=$2`, [finance.id, requestA]))
      assert.ok(await one(`SELECT 1 FROM public.notifications WHERE org_id=$1 AND recipient_profile_id=$2 AND type='account'`, [orgA, owner.profile]), 'owner notified')
      const again = await requests.decidePlanRequest({ invoiceId: requestA, staffUserId: finance.id, decision: 'reject' })
      assert.deepEqual([again.success, again.status], [false, 409], 'a decided request cannot be decided again')
    })

    await test('reject: the invoice is voided and the trial plan is untouched', async () => {
      const before = await sub(orgB)
      const id = (await billing.runBillingAction(orgB, ownerB.profile, { action: 'plan', plan: 'leads', cycle: 'annual' })).data.id
      assert.equal((await requests.decidePlanRequest({ invoiceId: id, staffUserId: finance.id, decision: 'reject' })).success, true)
      const after = await sub(orgB)
      assert.equal((await inv(id)).status, 'void')
      assert.deepEqual([after.status, after.included_seats, after.plan_version_id, after.pending_invoice_id], [before.status, before.included_seats, before.plan_version_id, null])
    })

    await test('approve & mark paid: a reference is required; then the invoice is paid and the plan active', async () => {
      const id = (await billing.runBillingAction(orgC, ownerC.profile, { action: 'plan', plan: 'leads', cycle: 'annual' })).data.id
      const noRef = await requests.decidePlanRequest({ invoiceId: id, staffUserId: finance.id, decision: 'paid' })
      assert.equal(noRef.success, false)
      assert.equal((await sub(orgC)).status, 'trial')
      assert.equal((await requests.decidePlanRequest({ invoiceId: id, staffUserId: finance.id, decision: 'paid', reference: `UTR${RUN}` })).success, true)
      const i = await inv(id), s = await sub(orgC)
      assert.deepEqual([i.status, i.payment_reference], ['paid', `manual:UTR${RUN}`])
      assert.deepEqual([s.status, s.billing_cycle, s.included_seats], ['active', 'annual', 10])
      assert.ok(await one(`SELECT 1 FROM public.org_subscription_payments WHERE invoice_id=$1 AND verified_by=$2 AND amount_cents=$3`, [id, finance.id, i.amount_cents]))
    })

    await test('the owner can cancel an open request; the plan stays as it is', async () => {
      const org = await mkOrg('Cancelco'), ownerD = await mkUser('ownerd')
      await db.query(`INSERT INTO public.org_members (org_id, profile_id, role) VALUES ($1,$2,'owner')`, [org, ownerD.profile])
      assert.equal((await billing.runBillingAction(org, ownerD.profile, { action: 'trial', plan: 'leads' })).success, true)
      const before = await sub(org)
      const id = (await billing.runBillingAction(org, ownerD.profile, { action: 'plan', plan: 'leads', cycle: 'monthly' })).data.id
      const r = await billing.runBillingAction(org, ownerD.profile, { action: 'cancel_request' })
      assert.equal(r.success, true)
      const after = await sub(org)
      assert.equal((await inv(id)).status, 'void')
      assert.deepEqual([after.status, after.included_seats, after.pending_invoice_id], [before.status, before.included_seats, null])
      assert.equal((await billing.runBillingAction(org, ownerD.profile, { action: 'cancel_request' })).status, 409, 'nothing left to cancel')
      assert.ok(await one(`SELECT 1 FROM public.org_audit_logs WHERE org_id=$1 AND action='billing.plan_request_cancelled'`, [org]))
    })

    console.log(`P77 plan requests: ${passed} checks passed.`)
  } finally {
    for (const o of orgs) {
      await db.query(`DELETE FROM public.notifications WHERE org_id=$1`, [o]).catch(() => {})
    }
    for (const id of authIds) await service.auth.admin.deleteUser(id).catch(() => {})
    await db.end()
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
