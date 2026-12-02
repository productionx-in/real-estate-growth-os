// lib/jobs/executive-brief.ts — brief.executive (21:01 IST daily, migration 20260116): the builder / MD's five-line
// summary of the workspace's day, as a notification (bell + phone push) and an e-mail to each owner. Once per owner
// per day (dedupe keys). Skips demo workspaces and owners who turned the daily e-mail off (the push still follows
// their alert settings). The numbers come from computeBrief(), a pure function (tests/executive-brief.test.mjs).
import type { SupabaseClient } from '@supabase/supabase-js'
import { istDay } from '@/lib/jobs/daily-reports'
import { announce } from '@/lib/notifications/announce'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, 'public', any>
const FIVE_MIN = 5 * 60_000

export interface BriefRows {
  leads: { created_at: string; received_at: string | null; first_action_at: string | null }[]
  visitsCompleted: number
  held: number
  booked: number
  overdueFollowUps: number
}
export interface Brief { newLeads: number; answeredPct: number | null; visits: number; held: number; booked: number; overdue: number; lines: string[] }

export function computeBrief(r: BriefRows): Brief {
  const newLeads = r.leads.length
  const answered = r.leads.filter((l) => l.first_action_at && new Date(l.first_action_at).getTime() - new Date(l.received_at ?? l.created_at).getTime() <= FIVE_MIN).length
  const answeredPct = newLeads ? Math.round((answered / newLeads) * 100) : null
  const s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  return {
    newLeads, answeredPct, visits: r.visitsCompleted, held: r.held, booked: r.booked, overdue: r.overdueFollowUps,
    lines: [
      s(newLeads, 'new lead', 'new leads'),
      answeredPct === null ? 'No new leads to answer' : `${answeredPct}% answered within 5 minutes`,
      `${s(r.visitsCompleted, 'site visit', 'site visits')} completed`,
      `${s(r.held, 'unit', 'units')} held · ${s(r.booked, 'unit', 'units')} booked`,
      r.overdueFollowUps ? `${s(r.overdueFollowUps, 'follow-up', 'follow-ups')} overdue` : 'No overdue follow-ups',
    ],
  }
}

async function loadBriefRows(db: Db, orgId: string, now: number): Promise<BriefRows> {
  const { today, tomorrow } = istDay(now)
  const from = new Date(today).toISOString(), to = new Date(tomorrow).toISOString()
  const count = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((r) => r.count ?? 0)
  const [{ data: leads }, visits, held, booked, overdue] = await Promise.all([
    db.from('leads').select('created_at, received_at, first_action_at').eq('org_id', orgId).is('merged_into_id', null).gte('created_at', from).lt('created_at', to).limit(5000),
    count(db.from('site_visits').select('id', { count: 'exact', head: true }).eq('org_id', orgId).eq('status', 'completed').gte('completed_at', from).lt('completed_at', to)),
    count(db.from('inventory_status_history').select('id', { count: 'exact', head: true }).eq('org_id', orgId).eq('new_status', 'on_hold').gte('created_at', from).lt('created_at', to)),
    count(db.from('inventory_status_history').select('id', { count: 'exact', head: true }).eq('org_id', orgId).eq('new_status', 'booked').gte('created_at', from).lt('created_at', to)),
    count(db.from('lead_tasks').select('id', { count: 'exact', head: true }).eq('org_id', orgId).eq('status', 'open').lt('due_at', new Date(now).toISOString())),
  ])
  return { leads: (leads ?? []) as BriefRows['leads'], visitsCompleted: visits, held, booked, overdueFollowUps: overdue }
}

export async function executiveBrief(_job: unknown, db: Db, now = Date.now()): Promise<void> {
  const { today } = istDay(now)
  const dateKey = new Date(today + 330 * 60_000).toISOString().slice(0, 10)
  const dateLabel = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }).format(new Date(now))
  const { data: orgs } = await db.from('organisations').select('id, name, slug, is_demo').in('lifecycle_state', ['active', 'grace'])
  for (const org of (orgs ?? []) as { id: string; name: string; slug: string; is_demo: boolean }[]) {
    if (org.is_demo) continue
    const b = computeBrief(await loadBriefRows(db, org.id, now))
    if (!b.newLeads && !b.visits && !b.held && !b.booked && !b.overdue) continue // a quiet day: nothing to say
    const { data: owners } = await db.from('org_members').select('profile_id, profile:profiles!org_members_profile_id_fkey(email_daily_report)').eq('org_id', org.id).eq('status', 'active').eq('role', 'owner')
    for (const o of (owners ?? []) as unknown as { profile_id: string; profile: { email_daily_report: boolean | null } | null }[]) {
      const wantsEmail = o.profile?.email_daily_report !== false
      await announce({
        orgId: org.id, to: { profileId: o.profile_id }, key: `brief:${org.id}:${o.profile_id}:${dateKey}`,
        notification: { type: 'daily_brief', title: `Today: ${b.lines[0]} · ${b.lines[1]}`, body: b.lines.slice(2).join(' · '), path: (slug) => `/${slug}` },
        ...(wantsEmail ? { email: { kind: 'executive_brief' as const, args: (orgName: string, slug: string) => ({ orgName, dateLabel, lines: b.lines, url: `/${slug}` }) } } : {}),
      }, db)
    }
  }
}
