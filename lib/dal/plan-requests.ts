// lib/dal/plan-requests.ts — Console side of plan requests (migration 20260133). A workspace that chooses a plan
// while online payment is off (or before paying) only RECORDS a request with a Due invoice; its current plan and
// limits do not change. The Platform Owner or finance then approve it (payment received, or on credit) or reject
// it. Callers authenticate the staff member first (authenticatePlatformAdmin, MFA); the database re-checks the role.
import { createServiceClient } from '@/lib/supabase/server'
import { announce } from '@/lib/notifications/announce'
import type { DalResult } from '@/lib/dal/routing'

export interface PlanRequestRow {
  invoiceId: string
  invoiceNumber: string
  orgId: string
  orgName: string
  orgSlug: string
  currentStatus: string
  currentPlan: string | null
  requestedPlan: string
  cycle: 'monthly' | 'annual'
  totalPaise: number
  requestedAt: string | null
}

export type PlanDecision = 'paid' | 'credit' | 'reject'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Untyped = { from: (t: string) => any; rpc: (f: string, a: Record<string, unknown>) => any }

export async function listPlanRequests(orgId?: string): Promise<PlanRequestRow[]> {
  const db = createServiceClient() as unknown as Untyped
  let q = db.from('org_subscriptions')
    .select('org_id, status, pending_invoice_id, pending_billing_cycle, pending_requested_at, plan:subscription_plan_versions!org_subscriptions_plan_version_id_fkey(plan:subscription_plans(name)), pending:subscription_plan_versions!org_subscriptions_pending_plan_version_id_fkey(plan:subscription_plans(name)), org:organisations(name, slug), invoice:org_subscription_invoices!org_subscriptions_pending_invoice_id_fkey(invoice_number, amount_cents)')
    .not('pending_invoice_id', 'is', null)
    .order('pending_requested_at', { ascending: true })
    .limit(100)
  if (orgId) q = q.eq('org_id', orgId)
  const { data, error } = await q
  if (error) { console.error('[plan-requests] list failed', error.message); return [] }
  type Row = {
    org_id: string; status: string; pending_invoice_id: string; pending_billing_cycle: 'monthly' | 'annual' | null; pending_requested_at: string | null
    plan: { plan: { name: string } | null } | null; pending: { plan: { name: string } | null } | null
    org: { name: string; slug: string } | null; invoice: { invoice_number: string; amount_cents: number } | null
  }
  return ((data ?? []) as Row[]).filter((r) => r.invoice && r.org).map((r) => ({
    invoiceId: r.pending_invoice_id, invoiceNumber: r.invoice!.invoice_number, orgId: r.org_id, orgName: r.org!.name, orgSlug: r.org!.slug,
    currentStatus: r.status, currentPlan: r.status === 'pending_payment' ? null : r.plan?.plan?.name ?? null,
    requestedPlan: r.pending?.plan?.name ?? 'Requested plan', cycle: r.pending_billing_cycle ?? 'monthly',
    totalPaise: Number(r.invoice!.amount_cents), requestedAt: r.pending_requested_at,
  }))
}

const MESSAGE: Record<PlanDecision, (plan: string) => { title: string; body: string }> = {
  paid: (plan) => ({ title: `Your ${plan} plan is active`, body: 'Payment received — thank you. Your new plan, seats and limits apply now.' }),
  credit: (plan) => ({ title: `Your ${plan} plan is active`, body: 'The RE team activated your plan now. The invoice stays due under Plan & billing.' }),
  reject: (plan) => ({ title: `Your ${plan} plan request was not approved`, body: 'Your current plan is unchanged. Reply to the RE team or request again under Plan & billing.' }),
}

export async function decidePlanRequest(i: {
  invoiceId: string; staffUserId: string; decision: PlanDecision; reference?: string | null; note?: string | null
}): Promise<DalResult<{ orgId: string; invoiceNumber: string }>> {
  const db = createServiceClient() as unknown as Untyped
  const { data: before } = await db.from('org_subscription_invoices')
    .select('org_id, plan:subscription_plan_versions(plan:subscription_plans(name))').eq('id', i.invoiceId).maybeSingle()
  const { data, error } = await db.rpc('billing_staff_decide_plan_request', {
    p_invoice: i.invoiceId, p_staff_user: i.staffUserId, p_decision: i.decision,
    p_reference: i.reference?.trim() || null, p_note: i.note?.trim() || null,
  })
  if (error) {
    const m = (error.message as string | undefined)?.match(/billing: (.+)$/)?.[1]
    return { success: false, error: m ? m.charAt(0).toUpperCase() + m.slice(1) + '.' : 'Could not record that decision.', status: m ? (/only the/.test(m) ? 403 : /no such/.test(m) ? 404 : 409) : 500 }
  }
  const r = data as { org_id: string; invoice_number: string }
  const plan = (before as { plan?: { plan?: { name?: string } | null } | null } | null)?.plan?.plan?.name ?? 'requested'
  // Fail-safe: the decision is already committed; a notification or e-mail problem never undoes it.
  // Activation uses the same key as the plan_active e-mail job (lib/jobs/customer-emails.ts), so it is sent once.
  const activated = i.decision !== 'reject'
  let sub: { included_seats?: number; additional_seats?: number; current_period_end?: string } | null = null
  if (activated) sub = (await db.from('org_subscriptions').select('included_seats, additional_seats, current_period_end').eq('org_id', r.org_id).maybeSingle()).data
  await announce({
    orgId: r.org_id, to: 'admins',
    key: activated ? `plan_active:${r.org_id}:${new Date().toISOString().slice(0, 10)}` : `plan_request_reject:${i.invoiceId}`,
    notification: { type: 'account', ...MESSAGE[i.decision](plan), path: (slug) => `/${slug}/billing` },
    ...(activated ? { email: { kind: 'plan_active' as const, args: (orgName: string, slug: string) => ({
      orgName, plan, seats: ((sub?.included_seats ?? 0) + (sub?.additional_seats ?? 0)) || null, renewsAt: sub?.current_period_end ?? null, urlPath: `/${slug}/billing`,
    }) } } : {}),
  })
  return { success: true, data: { orgId: r.org_id, invoiceNumber: r.invoice_number } }
}
