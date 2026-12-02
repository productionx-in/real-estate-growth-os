// lib/demo/showcase.ts — the showcase demo login, managed in the console (Platform Admin → Demo access). Server only.
//
//   • One demo workspace (organisations.is_demo, created only through demo_showcase_create_org, 20260114) filled with
//     fictional sample data: projects, towers, units with rates, a published plot map, ~36 leads across every stage,
//     follow-ups, site visits and activity history. It is a separate tenant, so RLS and every org-scoped query keep it
//     apart from customer data, and it can never see or touch another workspace.
//   • One sign-in account (the e-mail and password a Platform Owner/admin chooses), a Sales manager in the demo
//     workspace: the whole app — leads, inventory, plot maps, calendar, reports, workflows — but no workspace
//     settings, team, billing or integrations (those need owner/admin). It is never RE staff.
//   • Off = the account is banned on the Auth server and its sessions are revoked, so the demo login stops at once.
//   • E-mail from the demo workspace is never sent (lib/email/service.ts), so sample buyers are never contacted.
import type { SupabaseClient } from '@supabase/supabase-js'
import { passwordProblem } from '@/lib/auth/password-policy'
import { seedWorkspaceDemoData } from '@/lib/demo/seed'
import { sampleLayout } from '@/lib/plots/sample'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, 'public', any>
type Actor = { userId: string; role: string }
type Result<T> = { success: true; data: T } | { success: false; error: string; status: number }
const fail = (error: string, status = 400): Result<never> => ({ success: false, error, status })

export const DEMO_ORG = { name: 'Skyline Developers (Demo)', slug: 'skyline-demo' }
export const DEMO_ROLE = 'manager' as const
const BANNED = '876000h' // ~100 years: the Auth server refuses sign-in and refresh while switched off

export interface DemoStatus {
  enabled: boolean; email: string | null; orgSlug: string | null; seededAt: string | null
  counts: { leads: number; projects: number; units: number } | null
}

export async function demoStatus(db: Db): Promise<DemoStatus> {
  const { data: d } = await db.from('demo_access').select('enabled, email, org_id, seeded_at').maybeSingle()
  if (!d?.org_id) return { enabled: Boolean(d?.enabled), email: d?.email ?? null, orgSlug: null, seededAt: null, counts: null }
  const count = (t: string) => db.from(t).select('id', { count: 'exact', head: true }).eq('org_id', d.org_id).then((r) => r.count ?? 0)
  const [{ data: org }, leads, projects, units] = await Promise.all([
    db.from('organisations').select('slug').eq('id', d.org_id).maybeSingle(), count('leads'), count('projects'), count('inventory_items'),
  ])
  return { enabled: d.enabled, email: d.email, orgSlug: org?.slug ?? null, seededAt: d.seeded_at, counts: { leads, projects, units } }
}

/** Is this auth account the showcase demo login? (Used to keep it out of account-security changes.) */
export async function isDemoAccount(db: Db, authUserId: string): Promise<boolean> {
  const { data } = await db.from('demo_access').select('auth_user_id').maybeSingle()
  return Boolean(data?.auth_user_id && data.auth_user_id === authUserId)
}

/**
 * Turn the demo on or off and set its credentials. On first use it creates the account and the sample workspace.
 * A password is required when the account is created; afterwards it is optional (blank keeps the current one).
 */
export async function configureDemo(db: Db, actor: Actor, input: { enabled: boolean; email?: string | null; password?: string | null }): Promise<Result<DemoStatus>> {
  const { data: current } = await db.from('demo_access').select('enabled, email, auth_user_id, org_id').maybeSingle()
  const email = (input.email ?? current?.email ?? '').trim().toLowerCase() || null
  const password = input.password ? input.password : null
  if (input.enabled && !email) return fail('Enter the demo e-mail address.')
  if (password) { const p = passwordProblem(password, email); if (p) return fail(p) }

  let userId: string | null = current?.auth_user_id ?? null
  if (email) {
    const { data: owner } = await db.rpc('platform_account_id_by_email', { p_email: email })
    const existing = (owner as string | null) ?? null
    if (existing && existing !== userId) return fail('That e-mail already belongs to an RE account. Use an address only for the demo.', 409)
    if (!userId) {
      if (!password) return fail('Choose a password for the new demo login.')
      const { data, error } = await db.auth.admin.createUser({
        email, password, email_confirm: true,
        user_metadata: { full_name: 'Demo user' }, app_metadata: { regrow_demo_showcase: true },
      })
      if (error || !data.user) return fail(`The demo login could not be created: ${error?.message ?? 'unknown error'}`)
      userId = data.user.id
    } else {
      const patch: Record<string, unknown> = {}
      if (email !== current?.email) { patch.email = email; patch.email_confirm = true }
      if (password) patch.password = password
      if (Object.keys(patch).length) {
        const { error } = await db.auth.admin.updateUserById(userId, patch)
        if (error) return fail(`The demo login could not be updated: ${error.message}`)
      }
    }
  }

  const { error: saveErr } = await db.from('demo_access').upsert({
    singleton: true, enabled: input.enabled, email, auth_user_id: userId, updated_at: new Date().toISOString(), updated_by: actor.userId,
  }, { onConflict: 'singleton' })
  if (saveErr) return fail(saveErr.message, 500)

  if (userId) {
    // Visitors cannot lock the demo: any authenticator someone enrolled on it is removed whenever it is saved.
    const { data: f } = await db.auth.admin.mfa.listFactors({ userId })
    for (const factor of f?.factors ?? []) await db.auth.admin.mfa.deleteFactor({ userId, id: factor.id })
    const { error } = await db.auth.admin.updateUserById(userId, { ban_duration: input.enabled ? 'none' : BANNED })
    if (error) return fail(`The demo login could not be ${input.enabled ? 'switched on' : 'switched off'}: ${error.message}`, 500)
    if (!input.enabled || password) await db.rpc('revoke_user_sessions', { p_auth_user: userId })
  }
  if (input.enabled && userId) {
    const ws = await ensureWorkspace(db, userId)
    if (!ws.success) return ws
  }
  await audit(db, actor, input.enabled ? 'demo.enabled' : 'demo.disabled', { email, password_changed: Boolean(password) })
  return { success: true, data: await demoStatus(db) }
}

/** Delete the demo workspace's records and seed fresh sample data. The login stays as it is. */
export async function resetDemoData(db: Db, actor: Actor): Promise<Result<DemoStatus>> {
  const { data: d } = await db.from('demo_access').select('org_id, auth_user_id').maybeSingle()
  if (!d?.auth_user_id) return fail('Set up the demo login first.', 409)
  if (d.org_id) {
    const { error } = await db.rpc('demo_showcase_purge_org', { p_org: d.org_id })
    if (error) return fail(`The sample data could not be removed: ${error.message}`, 500)
  }
  const ws = await ensureWorkspace(db, d.auth_user_id)
  if (!ws.success) return ws
  await audit(db, actor, 'demo.reset', {})
  return { success: true, data: await demoStatus(db) }
}

async function audit(db: Db, actor: Actor, action: string, metadata: Record<string, unknown>) {
  await db.from('platform_audit_logs').insert({ actor_user_id: actor.userId, actor_role: actor.role, action, target_entity_type: 'demo_access', target_entity_id: null, metadata })
}

/** The demo workspace exists, the demo login is its Sales manager, and it has sample data. */
async function ensureWorkspace(db: Db, userId: string): Promise<Result<{ orgId: string }>> {
  const { data: d } = await db.from('demo_access').select('org_id, seeded_at').maybeSingle()
  let orgId = (d?.org_id as string | null) ?? null
  if (!orgId) {
    const { data: taken } = await db.from('organisations').select('id').eq('slug', DEMO_ORG.slug).maybeSingle()
    const slug = taken ? `${DEMO_ORG.slug}-${Math.random().toString(36).slice(2, 6)}` : DEMO_ORG.slug
    const { data, error } = await db.rpc('demo_showcase_create_org', { p_name: DEMO_ORG.name, p_slug: slug })
    if (error || !data) return fail(`The demo workspace could not be created: ${error?.message ?? 'unknown error'}`, 500)
    orgId = data as string
    const { data: plan } = await db.from('subscription_plan_versions').select('id, subscription_plans!inner(code)').eq('is_current', true).eq('subscription_plans.code', 'trial_developer').maybeSingle()
    const now = Date.now()
    await db.from('org_subscriptions').insert({
      org_id: orgId, plan_tier: 'free', status: 'active', billing_cycle: 'annual', included_seats: 10,
      plan_version_id: plan?.id ?? null,
      current_period_start: new Date(now).toISOString(), current_period_end: new Date(now + 10 * 365 * 86_400_000).toISOString(),
    })
  }
  const { data: profile } = await db.from('profiles').select('id').eq('auth_user_id', userId).maybeSingle()
  let profileId = profile?.id as string | undefined
  if (!profileId) {
    const { data: p } = await db.from('profiles').insert({ auth_user_id: userId, full_name: 'Demo user' }).select('id').single()
    profileId = p?.id
  }
  if (!profileId) return fail('The demo profile could not be created.', 500)
  await db.from('org_members').upsert({ org_id: orgId, profile_id: profileId, role: DEMO_ROLE, status: 'active' }, { onConflict: 'org_id,profile_id' })
  if (!d?.seeded_at || !d.org_id) {
    await seedSampleData(db, orgId, profileId)
    await db.from('demo_access').update({ seeded_at: new Date().toISOString() }).eq('singleton', true)
  }
  return { success: true, data: { orgId } }
}

// ── Sample data (all fictional) ─────────────────────────────────────────────────────────────────
const FIRST = ['Aarav', 'Ishita', 'Kabir', 'Meera', 'Nikhil', 'Sana', 'Tanvi', 'Yash', 'Diya', 'Rahul', 'Aditi', 'Varun', 'Riya', 'Siddharth', 'Nisha', 'Pranav', 'Zoya', 'Harsh']
const LAST = ['Sharma', 'Kulkarni', 'Patil', 'Reddy', 'Bose', 'Menon', 'Chopra', 'Gupta', 'Jain', 'Pillai', 'Shetty', 'Verma']
const SOURCES = ['website', 'meta_ads', 'google_ads', '99acres', 'housing', 'magicbricks', 'whatsapp', 'referral', 'walk_in']
const PLAN: [string, number][] = [['new', 6], ['contacted', 7], ['qualified', 6], ['site_visit_scheduled', 4], ['site_visited', 4], ['negotiation', 4], ['booked', 3], ['lost', 2]]

export async function seedSampleData(db: Db, orgId: string, profileId: string) {
  await seedWorkspaceDemoData(orgId, profileId) // projects, towers, apartments, plots and five leads
  const { data: projects } = await db.from('projects').select('id, category').eq('org_id', orgId)
  const apt = projects?.find((p) => p.category === 'apartments')?.id ?? null
  const plots = projects?.find((p) => p.category !== 'apartments')?.id ?? null
  const DAY = 86_400_000, now = Date.now()
  const at = (days: number, hour = 11) => { const t = new Date(now + days * DAY); t.setUTCHours(hour - 5, 30, 0, 0); return t.toISOString() }

  let n = 0
  const rows = PLAN.flatMap(([status, count]) => Array.from({ length: count }, () => {
    const i = n++
    const first = FIRST[(i * 7) % FIRST.length], last = LAST[(i * 5) % LAST.length]
    const budget = 5_000_000 + ((i * 3) % 10) * 1_000_000
    return {
      org_id: orgId, name: `${first} ${last}`, phone: `+91 90000 ${String(20000 + i * 37).padStart(5, '0')}`,
      email: `${first}.${last}.${i}@buyers.example.test`.toLowerCase(), source: SOURCES[i % SOURCES.length], status,
      priority: ['negotiation', 'site_visited'].includes(status) ? 'high' : ['low', 'medium', 'high'][i % 3],
      budget_min: budget, budget_max: budget + 2_500_000, assigned_to: status === 'new' && i % 3 === 0 ? null : profileId,
      project_id: i % 4 === 3 ? plots : apt, notes: 'Sample buyer for the demo (fictional).', tags: ['demo'],
      created_at: new Date(now - (2 + (i * 11) % 40) * DAY).toISOString(),
      next_follow_up_at: ['lost', 'booked'].includes(status) ? null : at(i % 4 === 0 ? -1 : i % 4),
      campaign_name: ['meta_ads', 'google_ads'].includes(SOURCES[i % SOURCES.length]) ? 'New launch campaign (demo)' : null,
    }
  }))
  const { data: leads } = await db.from('leads').insert(rows).select('id, status, project_id')
  const acts: Record<string, unknown>[] = [], tasks: Record<string, unknown>[] = [], visits: Record<string, unknown>[] = []
  ;(leads ?? []).forEach((l, i) => {
    acts.push({ lead_id: l.id, actor_id: profileId, type: 'created', note: 'Lead captured.', created_at: at(-20 - (i % 10)) })
    if (l.status !== 'new') acts.push({ lead_id: l.id, actor_id: profileId, type: 'call_logged', note: ['Spoke to the buyer; wants a weekend visit.', 'Discussed budget and loan eligibility.', 'Shared the brochure on WhatsApp.', 'Comparing with a nearby project.'][i % 4], created_at: at(-6 - (i % 5), 15) })
    if (!['lost', 'booked'].includes(l.status)) {
      const overdue = i % 4 === 0
      tasks.push({ org_id: orgId, lead_id: l.id, assigned_to: profileId, kind: ['call', 'whatsapp', 'meeting'][i % 3], due_at: overdue ? at(-1 - (i % 2), 10) : at(1 + (i % 5), 12), note: overdue ? 'Call back about pricing' : 'Share the cost sheet', status: 'open', created_by: profileId })
    }
    if (l.status === 'site_visit_scheduled') visits.push({ org_id: orgId, project_id: l.project_id ?? apt, lead_id: l.id, assigned_to: profileId, scheduled_at: at(i % 3, 11 + (i % 4)), status: 'scheduled', visitor_count: 2, notes: 'Weekend family visit', created_by: profileId })
    if (['site_visited', 'negotiation', 'booked'].includes(l.status)) visits.push({ org_id: orgId, project_id: l.project_id ?? apt, lead_id: l.id, assigned_to: profileId, scheduled_at: at(-3 - (i % 5), 11), status: 'completed', checked_in_at: at(-3 - (i % 5), 11), completed_at: at(-3 - (i % 5), 12), outcome: l.status === 'booked' ? 'booked' : 'interested', rating: 3 + (i % 3), visitor_count: 2, notes: 'Liked the show flat', created_by: profileId })
  })
  const results = await Promise.all([
    acts.length ? db.from('lead_activities').insert(acts) : null,
    tasks.length ? db.from('lead_tasks').insert(tasks) : null,
    visits.length ? db.from('site_visits').insert(visits) : null,
  ])
  for (const r of results) if (r?.error) console.error('[demo] sample data:', r.error.message)

  if (plots) await seedPlotMap(db, orgId, plots, profileId)
  // Seeding assigns many leads at once; keep the bell to a realistic handful of unread alerts.
  const { data: recent } = await db.from('notifications').select('id').eq('org_id', orgId).order('created_at', { ascending: false }).limit(5)
  let clear = db.from('notifications').update({ read_at: new Date().toISOString() }).eq('org_id', orgId).is('read_at', null)
  if (recent?.length) clear = clear.not('id', 'in', `(${recent.map((r) => r.id).join(',')})`)
  await clear
}

/** A published plot map for the plotted project: the sample layout, each plot linked to a unit of the project. */
async function seedPlotMap(db: Db, orgId: string, projectId: string, profileId: string) {
  const sample = sampleLayout()
  const keys = Object.keys(sample.plots)
  const { data: existing } = await db.from('inventory_items').select('id, unit_number').eq('org_id', orgId).eq('project_id', projectId).order('unit_number')
  const have = existing ?? []
  const extra = keys.slice(have.length).map((key) => {
    const p = sample.plots[key]
    return { org_id: orgId, project_id: projectId, unit_number: key, category: 'plotted_developments', area_value: p.area, area_unit: 'sqft', plot_area: p.area, base_rate: p.rate, total_price: p.price, status: p.status, facing: p.facing, is_corner_plot: p.corner }
  })
  let units = have
  if (extra.length) {
    const { data, error } = await db.from('inventory_items').insert(extra).select('id, unit_number')
    if (error) { console.error('[demo] plot units:', error.message); return }
    units = [...have, ...(data ?? [])]
  }
  await db.from('project_addons').upsert({ org_id: orgId, project_id: projectId, addon: 'plot_maps', status: 'active', activated_at: new Date().toISOString(), notes: 'Demo workspace' }, { onConflict: 'project_id,addon' })
  const { data: layout, error } = await db.from('plot_layouts').insert({
    org_id: orgId, project_id: projectId, name: 'Master layout', view_box: sample.viewBox,
    geometry: { shapes: sample.geometry.shapes, labels: sample.geometry.labels }, status: 'published', published_at: new Date().toISOString(),
    show_prices: true, north_deg: 20, created_by: profileId, updated_by: profileId,
  }).select('id').single()
  if (error || !layout) { console.error('[demo] plot map:', error?.message); return }
  const links = keys.slice(0, units.length).map((key, i) => ({ layout_id: layout.id, org_id: orgId, shape_key: key, unit_id: units[i].id }))
  const { error: linkErr } = await db.from('plot_layout_links').insert(links)
  if (linkErr) console.error('[demo] plot links:', linkErr.message)
  // Plots seeded as Booked / On Hold get their booking and hold records, so every count agrees (20260120).
  await db.rpc('reconcile_unit_records' as never, { p_org: orgId } as never)
}
