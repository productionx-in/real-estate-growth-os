// lib/platform/portal.ts — RE’s internal experiences: Platform Admin, Internal Sales, Internal Support.
// Every function takes the acting staff member ({ userId, role }) and checks what that role may do, on the server,
// before touching data (the routes also check the role and MFA first). Sales never reads customer CRM tables;
// support reads customer-opened cases only — customer business data still needs a customer-approved support grant.
// Every write is recorded in platform_audit_logs.
import { announce, emailSupportTeam } from '@/lib/notifications/announce'
import type { SupabaseClient } from '@supabase/supabase-js'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = SupabaseClient<any, 'public', any>
export type StaffRole = 'super_admin' | 'platform_admin' | 'finance_admin' | 'sales_manager' | 'sales_rep' | 'support_agent' | 'auditor'
export interface Actor { userId: string; role: StaffRole }
export type Result<T> = { success: true; data: T } | { success: false; error: string; status: number }
const fail = (error: string, status: number): Result<never> => ({ success: false, error, status })

/** What each role may do in the internal portal. The single source for routes, pages and navigation. */
export const CAN = {
  dashboard: ['super_admin', 'platform_admin', 'finance_admin', 'sales_manager', 'sales_rep', 'support_agent', 'auditor'],
  organisations: ['super_admin', 'platform_admin', 'finance_admin', 'sales_manager', 'sales_rep', 'support_agent', 'auditor'],
  staff: ['super_admin'],
  /** The showcase demo login: on/off, credentials, reset sample data. */
  demo: ['super_admin', 'platform_admin'],
  people: ['super_admin', 'platform_admin'],
  email: ['super_admin', 'platform_admin'],
  integrations: ['super_admin', 'platform_admin'],
  addons: ['super_admin', 'platform_admin'],
  /** Console → Pricing: plans, prices, pricing models, discounts, the website price switch (edit). */
  pricing: ['super_admin', 'platform_admin'],
  /** Console → Pricing, read-only (finance and sales see the catalogue and discounts). */
  pricingView: ['super_admin', 'platform_admin', 'finance_admin', 'sales_manager'],
  /** Console → Website content: edit, preview, publish and restore the public copy. */
  siteContent: ['super_admin', 'platform_admin'],
  /** Console → Website content, read-only (sales managers and auditors see drafts and history). */
  siteContentView: ['super_admin', 'platform_admin', 'sales_manager', 'auditor'],
  /** Interactive Plot Map set-up queue: stages, estimates, assignment, blockers (metadata only). */
  plotMapSetup: ['super_admin', 'platform_admin', 'support_agent'],
  /** Projects & plot maps control: project lifecycle per workspace (counts, statuses, events; metadata only). */
  projectsControl: ['super_admin', 'platform_admin', 'support_agent', 'auditor'],
  /** Import requests: PDFs / pictures a workspace sent for set-up — run the reader, send the draft, or return it. */
  importRequests: ['super_admin', 'platform_admin', 'support_agent'],
  salesRead: ['super_admin', 'sales_manager', 'sales_rep', 'auditor'],
  salesWrite: ['super_admin', 'sales_manager', 'sales_rep'],
  salesAll: ['super_admin', 'sales_manager', 'auditor'],
  supportRead: ['super_admin', 'platform_admin', 'support_agent', 'auditor'],
  supportWrite: ['super_admin', 'platform_admin', 'support_agent'],
  /** Public website visitor flow (site_pageviews): aggregate counts only, never customer data. */
  website: ['super_admin', 'sales_manager', 'auditor'],
} as const satisfies Record<string, readonly StaffRole[]>
export const can = (role: StaffRole, what: keyof typeof CAN) => (CAN[what] as readonly StaffRole[]).includes(role)

export const ROLE_LABEL: Record<StaffRole, string> = {
  super_admin: 'Platform Owner', platform_admin: 'Platform admin', finance_admin: 'Finance', sales_manager: 'Sales manager',
  sales_rep: 'Sales executive', support_agent: 'Support', auditor: 'Auditor (read-only)',
}

async function audit(db: Db, actor: Actor, action: string, type: string, id: string, metadata: Record<string, unknown> = {}) {
  const { error } = await db.from('platform_audit_logs').insert({ actor_user_id: actor.userId, actor_role: actor.role, action, target_entity_type: type, target_entity_id: id, metadata })
  if (error) throw new Error(`audit failed: ${error.message}`)
}

// ── Dashboard (real figures only) ──────────────────────────────────────────────────────────────
export async function dashboardFigures(db: Db, actor: Actor) {
  if (!can(actor.role, 'dashboard')) return null
  const soon = new Date(Date.now() + 7 * 86_400_000).toISOString()
  const [orgs, subs, cases, prospects, grants] = await Promise.all([
    db.from('organisations').select('id, type, lifecycle_state, billing_hold, is_demo'),
    db.from('org_subscriptions').select('org_id, status, billing_cycle, contracted_base_price_cents, additional_seats, contracted_additional_seat_price_cents, current_period_end'),
    can(actor.role, 'supportRead') ? db.from('support_cases').select('status, priority').in('status', ['open', 'in_progress', 'waiting_on_customer']) : Promise.resolve({ data: [] }),
    can(actor.role, 'salesRead') ? scopedProspects(db, actor).select('stage, next_follow_up_at') : Promise.resolve({ data: [] }),
    db.from('support_access_grants').select('status').in('status', ['pending', 'active']),
  ])
  // Demo workspaces are staging fixtures: never counted in revenue, paying subscriptions or customer totals.
  const o = (orgs.data ?? []).filter((x) => !x.is_demo)
  const realOrgIds = new Set(o.map((x) => x.id as string))
  const s = (subs.data ?? []).filter((x) => realOrgIds.has(x.org_id as string))
  const active = s.filter((x) => x.status === 'active' || x.status === 'past_due')
  // Monthly recurring revenue from contracted prices (annual contracts as twelfths), before GST.
  const mrrPaise = active.reduce((sum, x) => {
    const base = Number(x.contracted_base_price_cents ?? 0) + Number(x.additional_seats ?? 0) * Number(x.contracted_additional_seat_price_cents ?? 0) * (x.billing_cycle === 'annual' ? 10 : 1)
    return sum + (x.billing_cycle === 'annual' ? base / 12 : base)
  }, 0)
  const p = (prospects.data ?? []) as unknown as { stage: string; next_follow_up_at: string | null }[]
  return {
    organisations: { developer: o.filter((x) => x.type === 'developer').length, agency: o.filter((x) => x.type === 'channel_partner').length, readOnly: o.filter((x) => x.billing_hold || x.lifecycle_state === 'suspended').length },
    subscriptions: { paying: active.length, trial: s.filter((x) => x.status === 'trial').length, trialsEndingThisWeek: s.filter((x) => x.status === 'trial' && x.current_period_end && x.current_period_end < soon).length, expired: s.filter((x) => x.status === 'expired').length },
    mrrPaise: Math.round(mrrPaise),
    support: { open: (cases.data ?? []).length, urgent: ((cases.data ?? []) as { priority: string }[]).filter((c) => c.priority === 'urgent').length, grants: (grants.data ?? []).length },
    sales: can(actor.role, 'salesRead') ? {
      open: p.filter((x) => !['won', 'lost'].includes(x.stage)).length,
      won: p.filter((x) => x.stage === 'won').length,
      followUpsDue: p.filter((x) => x.next_follow_up_at && x.next_follow_up_at < new Date().toISOString() && !['won', 'lost'].includes(x.stage)).length,
    } : null,
  }
}

/** Counts of `dates` per week for the last `weeks` weeks, oldest first (week = 7 days ending at `now`). */
export function weeklySeries(dates: (string | null | undefined)[], weeks: number, now = Date.now()): number[] {
  const out = new Array(weeks).fill(0)
  const WEEK = 7 * 86_400_000
  for (const d of dates) {
    if (!d) continue
    const age = now - new Date(d).getTime()
    if (age < 0 || Number.isNaN(age)) continue
    const i = weeks - 1 - Math.floor(age / WEEK)
    if (i >= 0) out[i]++
  }
  return out
}

/** Sidebar badges: open support cases, new demo requests and overdue sales follow-ups, only for roles that can see them. */
export async function consoleNavCounts(db: Db, actor: Actor) {
  const nowIso = new Date().toISOString()
  const [cases, due] = await Promise.all([
    can(actor.role, 'supportRead') ? db.from('support_cases').select('id', { count: 'exact', head: true }).in('status', ['open', 'in_progress', 'waiting_on_customer']) : Promise.resolve({ count: 0 }),
    can(actor.role, 'salesRead') ? scopedProspects(db, actor).select('stage, next_follow_up_at') : Promise.resolve({ data: [] }),
  ])
  const [emailHeld, emailFailed] = can(actor.role, 'email')
    ? await Promise.all([
        db.from('email_outbox').select('id', { count: 'exact', head: true }).eq('status', 'held'),
        db.from('email_outbox').select('id', { count: 'exact', head: true }).eq('status', 'failed').gte('updated_at', new Date(Date.now() - 7 * 86_400_000).toISOString()),
      ])
    : [{ count: 0 }, { count: 0 }]
  const addonRequests = can(actor.role, 'addons')
    ? (await db.from('project_addons').select('project_id', { count: 'exact', head: true }).eq('status', 'pending')).count ?? 0
    : 0
  const p = ((due as { data?: unknown[] }).data ?? []) as { stage: string; next_follow_up_at: string | null }[]
  return {
    support: (cases as { count?: number | null }).count ?? 0,
    followUps: p.filter((x) => x.next_follow_up_at && x.next_follow_up_at < nowIso && !['won', 'lost'].includes(x.stage)).length,
    // New demo / contact requests nobody has picked up yet (stage "new").
    newRequests: p.filter((x) => x.stage === 'new').length,
    // Application e-mails held (configuration invalid) or failed: they need someone to look.
    emailAttention: can(actor.role, 'email') ? (emailHeld.count ?? 0) + (emailFailed.count ?? 0) : 0,
    // Add-on activation requests waiting for a Platform Owner.
    addonRequests,
  }
}

const AUDIT_READERS: StaffRole[] = ['super_admin', 'auditor']

/** Dashboard trend and activity. Workspace metadata and staff actions only; never customer business data. */
export async function dashboardActivity(db: Db, actor: Actor, weeks = 12) {
  if (!can(actor.role, 'dashboard')) return null
  const since = new Date(Date.now() - weeks * 7 * 86_400_000).toISOString()
  const [orgs, prospects, audit] = await Promise.all([
    db.from('organisations').select('created_at').eq('is_demo', false).gte('created_at', since),
    can(actor.role, 'salesRead') ? scopedProspects(db, actor).select('created_at') : Promise.resolve({ data: [] }),
    AUDIT_READERS.includes(actor.role)
      ? db.from('platform_audit_logs').select('id, created_at, actor_role, action, target_entity_type').order('created_at', { ascending: false }).limit(6)
      : Promise.resolve({ data: [] }),
  ])
  const prospectDates = ((prospects as { data?: unknown[] }).data ?? []) as { created_at: string }[]
  return {
    workspaces: weeklySeries((orgs.data ?? []).map((o) => o.created_at as string), weeks),
    prospects: can(actor.role, 'salesRead') ? weeklySeries(prospectDates.map((x) => x.created_at), weeks) : null,
    recent: ((audit as { data?: unknown[] }).data ?? []) as { id: string; created_at: string; actor_role: string; action: string; target_entity_type: string }[],
  }
}

// ── Internal Sales ─────────────────────────────────────────────────────────────────────────────
export interface Prospect {
  id: string; company_name: string; org_type: 'developer' | 'channel_partner'; city: string | null; team_size: number | null
  source: string; campaign: string | null; stage: Stage; lost_reason: string | null; owner_user_id: string | null
  contact_name: string | null; contact_email: string | null; contact_phone: string | null; notes: string | null
  next_follow_up_at: string | null; linked_org_id: string | null; created_at: string; updated_at: string
}

export const STAGES = ['new', 'contacted', 'interested', 'qualified', 'demo_scheduled', 'demo_done', 'trial_started', 'negotiation', 'won', 'lost'] as const
export type Stage = (typeof STAGES)[number]

/** Sales executives see their own and unassigned prospects; managers, the Platform Owner and auditors see all. */
function scopedProspects(db: Db, actor: Actor) {
  return {
    select: (cols: string) => {
      const q = db.from('internal_prospects').select(cols)
      return can(actor.role, 'salesAll') ? q : q.or(`owner_user_id.eq.${actor.userId},owner_user_id.is.null`)
    },
  }
}

export async function listProspects(db: Db, actor: Actor, filter: { stage?: string; mine?: boolean } = {}) {
  if (!can(actor.role, 'salesRead')) return fail('Not permitted.', 403)
  let q = scopedProspects(db, actor).select('*').order('updated_at', { ascending: false }).limit(300)
  if (filter.stage && (STAGES as readonly string[]).includes(filter.stage)) q = q.eq('stage', filter.stage)
  if (filter.mine) q = q.eq('owner_user_id', actor.userId)
  const { data, error } = await q
  if (error) return fail(error.message, 500)
  return { success: true as const, data: (data ?? []) as unknown as Prospect[] }
}

async function loadVisibleProspect(db: Db, actor: Actor, id: string) {
  const { data } = await db.from('internal_prospects').select('*').eq('id', id).maybeSingle<Prospect>()
  if (!data) return null
  if (!can(actor.role, 'salesAll') && data.owner_user_id && data.owner_user_id !== actor.userId) return null // not theirs: as if absent
  return data
}

export async function getProspect(db: Db, actor: Actor, id: string) {
  if (!can(actor.role, 'salesRead')) return fail('Not permitted.', 403)
  const p = await loadVisibleProspect(db, actor, id)
  if (!p) return fail('Prospect not found.', 404)
  const { data: activities } = await db.from('internal_prospect_activities').select('*').eq('prospect_id', id).order('created_at', { ascending: false })
  return { success: true as const, data: { ...p, activities: activities ?? [] } }
}

export interface ProspectInput {
  companyName: string; orgType: 'developer' | 'channel_partner'; city?: string | null; teamSize?: number | null
  source: 'website' | 'referral' | 'event' | 'outbound' | 'partner' | 'other'; campaign?: string | null
  contactName?: string | null; contactEmail?: string | null; contactPhone?: string | null; notes?: string | null; nextFollowUpAt?: string | null
}

export async function createProspect(db: Db, actor: Actor, input: ProspectInput) {
  if (!can(actor.role, 'salesWrite')) return fail('Not permitted.', 403)
  const { data, error } = await db.from('internal_prospects').insert({
    company_name: input.companyName, org_type: input.orgType, city: input.city ?? null, team_size: input.teamSize ?? null, source: input.source,
    campaign: input.campaign ?? null, contact_name: input.contactName ?? null, contact_email: input.contactEmail ?? null, contact_phone: input.contactPhone ?? null,
    notes: input.notes ?? null, next_follow_up_at: input.nextFollowUpAt ?? null,
    owner_user_id: actor.role === 'sales_rep' ? actor.userId : null, created_by: actor.userId,
  }).select('id').single()
  if (error) return fail(error.message.includes('check') ? 'Some details are not valid.' : error.message, 400)
  await audit(db, actor, 'sales.prospect_created', 'internal_prospects', data.id, { company: input.companyName })
  return { success: true as const, data: { id: data.id as string } }
}

export async function updateProspect(db: Db, actor: Actor, id: string, change: { stage?: Stage; lostReason?: string | null; ownerUserId?: string | null; nextFollowUpAt?: string | null; notes?: string | null; linkedOrgId?: string }) {
  if (!can(actor.role, 'salesWrite')) return fail('Not permitted.', 403)
  const p = await loadVisibleProspect(db, actor, id)
  if (!p) return fail('Prospect not found.', 404)
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
  const log: string[] = []
  if (change.ownerUserId !== undefined && change.ownerUserId !== p.owner_user_id) {
    // Executives may only take an unassigned prospect for themselves; managers and the owner assign anyone on sales.
    if (!can(actor.role, 'salesAll')) {
      if (p.owner_user_id || change.ownerUserId !== actor.userId) return fail('Only a sales manager can reassign prospects.', 403)
    } else if (change.ownerUserId) {
      const { data: target } = await db.from('platform_users').select('role').eq('user_id', change.ownerUserId).eq('is_active', true).maybeSingle()
      if (!target || !['sales_rep', 'sales_manager', 'super_admin'].includes(target.role)) return fail('Prospects can only be assigned to sales staff.', 400)
    }
    patch.owner_user_id = change.ownerUserId
    log.push(`assigned to ${change.ownerUserId ?? 'nobody'}`)
  }
  if (change.stage && change.stage !== p.stage) {
    if (change.stage === 'lost' && !change.lostReason?.trim()) return fail('Say why the prospect was lost.', 400)
    patch.stage = change.stage
    patch.lost_reason = change.stage === 'lost' ? change.lostReason!.trim() : null
    log.push(`stage ${p.stage} → ${change.stage}`)
  }
  if (change.nextFollowUpAt !== undefined) patch.next_follow_up_at = change.nextFollowUpAt
  if (change.notes !== undefined) patch.notes = change.notes
  if (change.linkedOrgId !== undefined) {
    // Re-linking a workspace (e.g. the first one was deleted and a new one created): sales managers and the owner.
    if (!can(actor.role, 'salesAll') || actor.role === 'auditor') return fail('Only a sales manager or the Platform Owner can link a workspace.', 403)
    if (p.linked_org_id) return fail('This request already has a workspace.', 409)
    const { data: org } = await db.from('organisations').select('id, slug').eq('id', change.linkedOrgId).maybeSingle()
    if (!org) return fail('Workspace not found.', 404)
    const { data: taken } = await db.from('internal_prospects').select('id').eq('linked_org_id', change.linkedOrgId).neq('id', id).limit(1)
    if ((taken ?? []).length) return fail('That workspace is already linked to another request.', 409)
    patch.linked_org_id = change.linkedOrgId
    log.push(`workspace linked (/${org.slug})`)
  }
  const { error } = await db.from('internal_prospects').update(patch).eq('id', id)
  if (error) return fail(error.message, 400)
  for (const l of log) await db.from('internal_prospect_activities').insert({ prospect_id: id, kind: l.startsWith('stage') || l.startsWith('workspace') ? 'stage_change' : 'assignment', body: l, actor: actor.userId })
  await audit(db, actor, 'sales.prospect_updated', 'internal_prospects', id, { changes: log, followUp: change.nextFollowUpAt ?? undefined })
  return { success: true as const, data: { id } }
}

export async function addProspectActivity(db: Db, actor: Actor, id: string, kind: 'call' | 'email' | 'meeting' | 'note', body: string) {
  if (!can(actor.role, 'salesWrite')) return fail('Not permitted.', 403)
  if (!(await loadVisibleProspect(db, actor, id))) return fail('Prospect not found.', 404)
  const { error } = await db.from('internal_prospect_activities').insert({ prospect_id: id, kind, body, actor: actor.userId })
  if (error) return fail('Could not save the activity.', 400)
  await db.from('internal_prospects').update({ updated_at: new Date().toISOString() }).eq('id', id)
  await audit(db, actor, 'sales.activity_logged', 'internal_prospects', id, { kind })
  return { success: true as const, data: { id } }
}

/**
 * Demo and consultation requests from the website arrive as leads in RE’s own workspace (the website form's
 * connection, REGROW_DEMO_FORM_CONNECTION_ID). Import them as prospects, once each. Reads only that connection's
 * leads — RE’s own enquiries, never a customer's.
 */
export async function importWebsiteRequests(db: Db, actor: Actor, connectionId: string | null) {
  if (!can(actor.role, 'salesAll') || actor.role === 'auditor') return fail('Only a sales manager or the Platform Owner can import requests.', 403)
  if (!connectionId) return fail('The website form connection is not configured (REGROW_DEMO_FORM_CONNECTION_ID).', 503)
  const { data: leads, error } = await db.from('leads').select('id, name, phone, email, notes, campaign_name, created_at').eq('connection_id', connectionId).order('created_at', { ascending: false }).limit(500)
  if (error) return fail(error.message, 500)
  let imported = 0
  for (const l of leads ?? []) {
    const notes = String(l.notes ?? '')
    const field = (label: string) => notes.match(new RegExp(`^${label}: (.+)$`, 'm'))?.[1]?.trim() ?? null
    const company = field('Company')
    const { error: e } = await db.from('internal_prospects').insert({
      company_name: (company?.replace(/\s*\((Developer \/ builder|Channel-partner agency)\)$/, '') || l.name || 'Website request').slice(0, 200),
      org_type: /Channel-partner agency/.test(company ?? '') ? 'channel_partner' : 'developer',
      team_size: Number(field('Sales team size')) || null, source: 'website', campaign: l.campaign_name ?? field('Request'),
      contact_name: l.name, contact_email: l.email, contact_phone: l.phone, notes, source_ref: `website-request:${l.id}`, created_by: actor.userId,
      created_at: l.created_at,
    })
    if (!e) imported++
  }
  await audit(db, actor, 'sales.website_requests_imported', 'integration_connections', connectionId, { imported })
  return { success: true as const, data: { imported } }
}

// ── Internal Support (staff side) ──────────────────────────────────────────────────────────────
export async function listCases(db: Db, actor: Actor, filter: { status?: string; mine?: boolean } = {}) {
  if (!can(actor.role, 'supportRead')) return fail('Not permitted.', 403)
  let q = db.from('support_cases').select('id, org_id, subject, category, priority, status, assignee_user_id, created_at, updated_at').order('updated_at', { ascending: false }).limit(300)
  if (filter.status === 'active') q = q.in('status', ['open', 'in_progress', 'waiting_on_customer'])
  else if (filter.status) q = q.eq('status', filter.status)
  if (filter.mine) q = q.eq('assignee_user_id', actor.userId)
  const { data, error } = await q
  if (error) return fail(error.message, 500)
  const orgIds = [...new Set((data ?? []).map((c) => c.org_id))]
  const { data: orgs } = orgIds.length ? await db.from('organisations').select('id, name').in('id', orgIds) : { data: [] }
  const name = new Map((orgs ?? []).map((o) => [o.id, o.name]))
  return { success: true as const, data: (data ?? []).map((c) => ({ ...c, org_name: name.get(c.org_id) ?? '—' })) }
}

export async function getCaseForStaff(db: Db, actor: Actor, id: string) {
  if (!can(actor.role, 'supportRead')) return fail('Not permitted.', 403)
  const { data: c } = await db.from('support_cases').select('*').eq('id', id).maybeSingle()
  if (!c) return fail('Case not found.', 404)
  const [{ data: messages }, { data: org }] = await Promise.all([
    db.from('support_case_messages').select('id, author_kind, author_label, body, internal, created_at').eq('case_id', id).order('created_at'),
    db.from('organisations').select('id, name, slug, type').eq('id', c.org_id).single(),
  ])
  return { success: true as const, data: { ...c, org, messages: messages ?? [] } }
}

export async function staffReply(db: Db, actor: Actor & { label: string }, id: string, body: string, internal: boolean) {
  if (!can(actor.role, 'supportWrite')) return fail('Not permitted.', 403)
  const { data: c } = await db.from('support_cases').select('id, status, org_id, subject, opened_by_profile').eq('id', id).maybeSingle()
  if (!c) return fail('Case not found.', 404)
  if (c.status === 'closed') return fail('This case is closed.', 409)
  const { error } = await db.from('support_case_messages').insert({ case_id: id, author_kind: 'staff', author_user: actor.userId, author_label: `${actor.label} (RE support)`, body, internal })
  if (error) return fail('Could not save the reply.', 400)
  await db.from('support_cases').update({ updated_at: new Date().toISOString(), status: internal ? c.status : 'waiting_on_customer' }).eq('id', id)
  // The customer who opened the case hears about the reply at once (bell, banner with a sound, push and e-mail).
  if (!internal && c.opened_by_profile) {
    await announce({
      orgId: c.org_id, to: { profileId: c.opened_by_profile }, key: `support_reply:${id}:${Date.now()}`,
      notification: { type: 'support', title: 'RE support replied', body: `On “${c.subject}”. Open it to read and reply.`, path: (slug) => `/${slug}/help` },
      email: { kind: 'support_reply', args: (orgName, slug) => ({ orgName, subject: c.subject, urlPath: `/${slug}/help` }) },
    }, db as never)
  }
  await audit(db, actor, internal ? 'support.case_note_added' : 'support.case_replied', 'support_cases', id)
  return { success: true as const, data: { id } }
}

export async function updateCase(db: Db, actor: Actor, id: string, change: { status?: string; priority?: string; assigneeUserId?: string | null }) {
  if (!can(actor.role, 'supportWrite')) return fail('Not permitted.', 403)
  const { data: c } = await db.from('support_cases').select('id, status, org_id, subject, opened_by_profile').eq('id', id).maybeSingle()
  if (!c) return fail('Case not found.', 404)
  if (change.assigneeUserId) {
    const { data: t } = await db.from('platform_users').select('role').eq('user_id', change.assigneeUserId).eq('is_active', true).maybeSingle()
    if (!t || !['support_agent', 'platform_admin', 'super_admin'].includes(t.role)) return fail('Cases can only be assigned to support staff.', 400)
  }
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (change.status) { patch.status = change.status; if (change.status === 'resolved') patch.resolved_at = new Date().toISOString() }
  if (change.priority) patch.priority = change.priority
  if (change.assigneeUserId !== undefined) patch.assignee_user_id = change.assigneeUserId
  const { error } = await db.from('support_cases').update(patch).eq('id', id)
  if (error) return fail('Invalid change.', 400)
  await audit(db, actor, 'support.case_updated', 'support_cases', id, change)
  if (change.status && change.status !== c.status && ['resolved', 'closed', 'in_progress'].includes(change.status) && c.opened_by_profile) {
    const word = change.status === 'in_progress' ? 'being worked on' : change.status
    await announce({
      orgId: c.org_id, to: { profileId: c.opened_by_profile }, key: `support_update:${id}:${change.status}:${Date.now()}`,
      notification: { type: 'support', title: `Your support case is ${word}`, body: `“${c.subject}”`, path: (slug) => `/${slug}/help` },
      ...(change.status === 'in_progress' ? {} : { email: { kind: 'support_update' as const, args: (orgName: string, slug: string) => ({ orgName, subject: c.subject, status: word, urlPath: `/${slug}/help` }) } }),
    }, db as never)
  }
  return { success: true as const, data: { id } }
}

// ── Customer side of support (Help page in the workspace) ──────────────────────────────────────
const SEE_ALL_CASES = ['owner', 'admin']

export async function listOrgCases(db: Db, orgId: string, member: { profileId: string; role: string }) {
  let q = db.from('support_cases').select('id, subject, category, priority, status, created_at, updated_at, opened_by_profile').eq('org_id', orgId).order('updated_at', { ascending: false })
  if (!SEE_ALL_CASES.includes(member.role)) q = q.eq('opened_by_profile', member.profileId)
  const { data } = await q
  return data ?? []
}

export async function getOrgCase(db: Db, orgId: string, member: { profileId: string; role: string }, id: string) {
  const { data: c } = await db.from('support_cases').select('id, subject, category, priority, status, created_at, opened_by_profile').eq('id', id).eq('org_id', orgId).maybeSingle()
  if (!c || (!SEE_ALL_CASES.includes(member.role) && c.opened_by_profile !== member.profileId)) return null
  // Internal staff notes are never returned to the customer.
  const { data: messages } = await db.from('support_case_messages').select('id, author_kind, author_label, body, created_at').eq('case_id', id).eq('internal', false).order('created_at')
  return { ...c, messages: messages ?? [] }
}

export async function openCase(db: Db, orgId: string, member: { profileId: string; userId: string; label: string }, input: { subject: string; category: string; body: string; priority?: string }) {
  const { data, error } = await db.from('support_cases').insert({ org_id: orgId, opened_by_profile: member.profileId, subject: input.subject, category: input.category, priority: input.priority === 'urgent' || input.priority === 'high' ? input.priority : 'normal' }).select('id').single()
  if (error) return fail('Some details are not valid.', 400)
  await db.from('support_case_messages').insert({ case_id: data.id, author_kind: 'customer', author_user: member.userId, author_label: member.label, body: input.body })
  await db.from('org_audit_logs').insert({ org_id: orgId, actor_kind: 'member', actor_user_id: member.userId, actor_profile_id: member.profileId, actor_label: member.label, action: 'support.case_opened', target_type: 'support_cases', target_id: data.id, metadata: { subject: input.subject } })
  const { data: o } = await db.from('organisations').select('name').eq('id', orgId).maybeSingle()
  await emailSupportTeam(db as never, { orgId, key: `support_staff:opened:${data.id}`, args: { orgName: o?.name ?? 'A workspace', subject: input.subject, event: 'opened', who: member.label, priority: input.priority ?? 'normal', urlPath: `/platform/support/${data.id}` } })
  return { success: true as const, data: { id: data.id as string } }
}

export async function customerReply(db: Db, orgId: string, member: { profileId: string; userId: string; role: string; label: string }, id: string, body: string) {
  const c = await getOrgCase(db, orgId, member, id)
  if (!c) return fail('Case not found.', 404)
  if (c.status === 'closed') return fail('This case is closed. Please open a new one.', 409)
  const { error } = await db.from('support_case_messages').insert({ case_id: id, author_kind: 'customer', author_user: member.userId, author_label: member.label, body })
  if (error) return fail('Could not send the message.', 400)
  await db.from('support_cases').update({ status: c.status === 'resolved' || c.status === 'waiting_on_customer' ? 'open' : c.status, updated_at: new Date().toISOString() }).eq('id', id)
  const { data: o } = await db.from('organisations').select('name').eq('id', orgId).maybeSingle()
  await emailSupportTeam(db as never, { orgId, key: `support_staff:replied:${id}:${Date.now()}`, args: { orgName: o?.name ?? 'A workspace', subject: c.subject, event: 'replied', who: member.label, priority: 'normal', urlPath: `/platform/support/${id}` } })
  return { success: true as const, data: { id } }
}

// ── Staff accounts (Platform Owner only) ───────────────────────────────────────────────────────
export async function listStaff(db: Db, actor: Actor) {
  if (!can(actor.role, 'staff')) return fail('Not permitted.', 403)
  const { data } = await db.from('platform_users').select('id, user_id, role, is_active, created_at, updated_at').order('created_at')
  const founding = await foundingStaffRecord(db)
  const out = []
  for (const s of data ?? []) {
    const { data: u } = await db.auth.admin.getUserById(s.user_id)
    out.push({ ...s, founding: s.id === founding, email: u?.user?.email ?? '—', invited: Boolean(u?.user && !setupFinished(u.user)), mfa: (u?.user?.factors ?? []).some((f: { status: string }) => f.status === 'verified') })
  }
  return { success: true as const, data: out }
}

/**
 * Give an existing RE account a staff role. Accounts are never created here: the person signs up or is invited
 * first, and must enrol an authenticator app before any console page opens (AAL2). Production staff accounts are
 * added only with the founder's approval (docs/design/internal-portal.md §5).
 */
export async function addStaff(db: Db, actor: Actor, email: string, role: StaffRole, origin: string | null = null) {
  if (!can(actor.role, 'staff')) return fail('Not permitted.', 403)
  let target = await findUserByEmail(db, email)
  let setupLink: string | null = null
  if (!target) {
    // No account yet: create it without a password and hand the owner a one-time link to give the person.
    const invite = await staffSetupLink(db, email, 'invite', origin)
    if (!invite.success) return invite
    target = invite.data.userId
    setupLink = invite.data.link
  }
  const { data: existing } = await db.from('platform_users').select('id').eq('user_id', target).maybeSingle()
  if (existing) {
    // Already added but never signed in (e.g. the first link expired): issue a fresh link instead of an error.
    if (!setupLink && (await neverSignedIn(db, target))) {
      const again = await staffSetupLink(db, email, 'recovery', origin)
      if (!again.success) return again
      await audit(db, actor, 'staff.setup_link_reissued', 'platform_users', existing.id, { email })
      const emailed = await emailStaffInvite(db, actor, { platformUserId: existing.id as string, email, link: again.data.link })
      return { success: true as const, data: { id: existing.id as string, setupLink: again.data.link, reissued: true, emailed } }
    }
    return fail('This person is already on the staff list; change their role instead.', 409)
  }
  if (!setupLink && (await neverSignedIn(db, target))) {
    const first = await staffSetupLink(db, email, 'recovery', origin)
    if (first.success) setupLink = first.data.link
  }
  const { data, error } = await db.from('platform_users').insert({ user_id: target, role, is_active: true, mfa_enforced: true }).select('id').single()
  if (error) return fail(error.message, 400)
  await audit(db, actor, 'staff.added', 'platform_users', data.id, { email, role, setup_link_issued: Boolean(setupLink) })
  const emailed = setupLink ? await emailStaffInvite(db, actor, { platformUserId: data.id as string, email, link: setupLink }) : null
  return { success: true as const, data: { id: data.id as string, setupLink, reissued: false, emailed } }
}

/** A fresh one-time setup link for a staff member who has not finished setting up (no authenticator yet), e-mailed to them (and returned, so the
 *  owner can also pass it on privately). Someone who has signed in resets their own password from /staff. */
export async function resendStaffInvite(db: Db, actor: Actor, platformUserId: string, origin: string | null) {
  if (!can(actor.role, 'staff')) return fail('Not permitted.', 403)
  const { data: s } = await db.from('platform_users').select('id, user_id, is_active').eq('id', platformUserId).maybeSingle()
  if (!s) return fail('Staff member not found.', 404)
  if (!s.is_active) return fail('Reactivate this person first.', 409)
  const { data: u } = await db.auth.admin.getUserById(s.user_id)
  const email = u?.user?.email
  if (!email) return fail('This account has no e-mail address.', 409)
  if (setupFinished(u?.user)) return fail('They have already finished setting up. If they forgot their password, they can reset it from the staff sign-in page.', 409)
  const link = await staffSetupLink(db, email, 'recovery', origin)
  if (!link.success) return link
  await audit(db, actor, 'staff.setup_link_reissued', 'platform_users', s.id, { email })
  const emailed = await emailStaffInvite(db, actor, { platformUserId: s.id, email, link: link.data.link })
  return { success: true as const, data: { id: s.id as string, setupLink: link.data.link, reissued: true, emailed } }
}

/** Set-up is finished once the person has an authenticator app (they chose a password and signed in to enrol it).
 *  Opening the setup link alone already counts as a sign-in, so last_sign_in_at cannot tell. */
export function setupFinished(user: { factors?: { status: string }[] | null } | null | undefined): boolean {
  return (user?.factors ?? []).some((f) => f.status === 'verified')
}

/** E-mail the setup link (stored only encrypted in the outbox). Returns how delivery went; never throws. */
async function emailStaffInvite(db: Db, actor: Actor, i: { platformUserId: string; email: string; link: string }): Promise<'sent' | 'queued' | 'failed'> {
  try {
    const { sendEmailNow, sealForPayload } = await import('@/lib/email/service')
    const { createHash } = await import('node:crypto')
    const { data: p } = await db.from('profiles').select('full_name').eq('auth_user_id', actor.userId).maybeSingle()
    const { data: row } = await db.from('platform_users').select('role').eq('id', i.platformUserId).maybeSingle()
    const r = await sendEmailNow(db, {
      orgId: null, category: 'staff', template: 'staff.invite', to: i.email,
      idempotencyKey: `staff-invite:${i.platformUserId}:${createHash('sha256').update(i.link).digest('hex').slice(0, 16)}`,
      payload: { platformUserId: i.platformUserId, role: ROLE_LABEL[(row?.role ?? 'sales_rep') as StaffRole] ?? 'Staff', inviterName: p?.full_name ?? null, linkEnc: sealForPayload(i.link) },
    })
    return r.outcome === 'sent' ? 'sent' : r.outcome === 'failed' ? 'failed' : 'queued'
  } catch (e) {
    console.error('[staff] invite e-mail failed', e instanceof Error ? e.message : e)
    return 'failed'
  }
}

/** One-time link that signs the person in once and opens "Set a new password". Never logged or audited itself. */
export function staffSetupUrl(origin: string, tokenHash: string, type: 'invite' | 'recovery') {
  const q = new URLSearchParams({ token_hash: tokenHash, type, next: '/reset-password', for: 'staff' })
  return `${origin.replace(/\/+$/, '')}/auth/confirm?${q.toString()}`
}

async function staffSetupLink(db: Db, email: string, type: 'invite' | 'recovery', origin: string | null) {
  if (!origin) return fail('The app address is not configured, so a setup link cannot be made.', 500)
  const { data, error } = await db.auth.admin.generateLink({ type, email })
  const hash = data?.properties?.hashed_token
  if (error || !hash || !data.user) return fail(`Could not create the sign-in account: ${error?.message ?? 'no link returned'}`, 400)
  return { success: true as const, data: { userId: data.user.id, link: staffSetupUrl(origin, hash, type) } }
}

async function neverSignedIn(db: Db, userId: string) {
  const { data } = await db.auth.admin.getUserById(userId)
  return Boolean(data?.user && !data.user.last_sign_in_at)
}

export async function changeStaff(db: Db, actor: Actor, platformUserId: string, change: { role?: StaffRole; active?: boolean }) {
  if (!can(actor.role, 'staff')) return fail('Not permitted.', 403)
  const { data: s } = await db.from('platform_users').select('id, user_id, role, is_active').eq('id', platformUserId).maybeSingle()
  if (!s) return fail('Staff member not found.', 404)
  if (s.user_id === actor.userId) return fail('You cannot change your own access.', 403)
  const losingOwner = s.role === 'super_admin' && s.is_active && ((change.role && change.role !== 'super_admin') || change.active === false)
  if (losingOwner) {
    const { count } = await db.from('platform_users').select('id', { count: 'exact', head: true }).eq('role', 'super_admin').eq('is_active', true)
    if ((count ?? 0) <= 1) return fail('There must always be at least one active Platform Owner.', 409)
  }
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (change.role) patch.role = change.role
  if (change.active !== undefined) patch.is_active = change.active
  const { error } = await db.from('platform_users').update(patch).eq('id', s.id)
  if (error) return fail(error.message, 400)
  // A deactivated staff member is signed out at once (the console already refuses them on every request).
  if (change.active === false) await db.rpc('revoke_user_sessions', { p_auth_user: s.user_id })
  await audit(db, actor, change.active === false ? 'staff.deactivated' : change.active === true ? 'staff.reactivated' : 'staff.role_changed', 'platform_users', s.id, { from: s.role, ...change })
  return { success: true as const, data: { id: s.id } }
}

/** The staff record of the account that set up the platform (20260032). The bootstrap record refers to it and is
 *  permanent by design, so that record can be deactivated — which removes all console access — but never deleted. */
async function foundingStaffRecord(db: Db): Promise<string | null> {
  const { data } = await db.from('platform_bootstrap_state').select('initial_super_admin_record_id').maybeSingle()
  return (data?.initial_super_admin_record_id as string | undefined) ?? null
}

/** Take a deactivated person off the staff list. Their RE sign-in account is kept; the audit trail too. */
export async function removeStaff(db: Db, actor: Actor, platformUserId: string) {
  if (!can(actor.role, 'staff')) return fail('Not permitted.', 403)
  const { data: s } = await db.from('platform_users').select('id, user_id, role, is_active').eq('id', platformUserId).maybeSingle()
  if (!s) return fail('Staff member not found.', 404)
  if (s.user_id === actor.userId) return fail('You cannot remove yourself.', 403)
  if (s.is_active) return fail('Deactivate this person first, then remove them.', 409)
  if (s.id === (await foundingStaffRecord(db))) {
    return fail('This account set up the platform and stays on the permanent record. Deactivated, it has no console access.', 409)
  }
  const { data: u } = await db.auth.admin.getUserById(s.user_id)
  const { error } = await db.from('platform_users').delete().eq('id', s.id)
  if (error) return fail('Could not remove this person. Nothing was changed.', 400)
  await audit(db, actor, 'staff.removed', 'platform_users', s.id, { role: s.role, email: u?.user?.email ?? null })
  return { success: true as const, data: { id: s.id } }
}

async function findUserByEmail(db: Db, email: string): Promise<string | null> {
  const { data, error } = await db.rpc('platform_account_id_by_email', { p_email: email })
  if (error) throw new Error(`account lookup failed: ${error.message}`)
  return (data as string | null) ?? null
}
