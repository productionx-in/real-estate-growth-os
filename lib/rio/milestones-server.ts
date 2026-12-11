// lib/rio/milestones-server.ts — reads the verified rows behind Rio's phase-2 moments, for ONE person: the caller, whose
// organisation and profile come from authorizeOrgAccess. Nothing here takes a profile id from the browser, and nothing reads
// another person's numbers (no leaderboard, no team totals). Roles that may not see pipeline numbers (read-only, post-sales)
// are refused before any query. Every query is scoped by organisation; lead rows are checked with the central visibility rule.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { MemberRole } from '@/types/database'
import { canSeeLead } from '@/lib/auth/permissions'
import { resolveLeadViewer } from '@/lib/dal/viewer'
import { getOwnTargetProgress } from '@/lib/dal/performance'
import { BUILTIN_ACHIEVEMENTS } from '@/lib/performance/rules'
import { CELEBRATE_DAYS, seesPipeline, VISIT_LEAD_MINUTES, type DueFacts, type TargetFact, type UnlockFact } from '@/lib/rio/milestones'

type Db = SupabaseClient

export interface PersonFacts { gamificationOn: boolean; unlocks: UnlockFact[]; targets: TargetFact[]; due: DueFacts | null }
export const NO_FACTS: PersonFacts = { gamificationOn: false, unlocks: [], targets: [], due: null }

interface Def { key: string; description: string; metric: string; threshold: number | string; window_kind: 'all' | 'week' | 'month'; active: boolean }

/** The caller's own recent achievement unlocks, each joined to the rule it was won under (verified rows only). */
export async function readUnlocks(db: Db, orgId: string, profileId: string, now: Date): Promise<UnlockFact[]> {
  const since = new Date(now.getTime() - CELEBRATE_DAYS * 86_400_000).toISOString()
  const { data, error } = await db.from('achievement_unlocks').select('key, window_start, title, xp, unlocked_at')
    .eq('org_id', orgId).eq('profile_id', profileId).gte('unlocked_at', since).order('unlocked_at', { ascending: true }).limit(10)
  if (error || !data?.length) return []
  const { data: defs } = await db.from('achievement_defs').select('key, description, metric, threshold, window_kind, active').eq('org_id', orgId).in('key', data.map((u) => (u as { key: string }).key))
  const own = new Map(((defs ?? []) as Def[]).map((d) => [d.key, d]))
  return (data as { key: string; window_start: string; title: string; xp: number; unlocked_at: string }[]).map((u) => {
    const d = own.get(u.key)
    const b = BUILTIN_ACHIEVEMENTS.find((x) => x.key === u.key)
    const rule = d ? { description: d.description, metric: d.metric, threshold: Number(d.threshold), window: d.window_kind } : b ? { description: b.description, metric: b.metric as string, threshold: b.threshold, window: b.window } : {}
    return { key: u.key, windowStart: String(u.window_start).slice(0, 10), title: u.title, xp: Number(u.xp) || 0, unlockedAt: u.unlocked_at, ...rule }
  })
}

/** Follow-ups due now (or overdue) and site visits starting soon, assigned to the caller, on leads the caller may see. */
export async function readDue(db: Db, a: { orgId: string; profileId: string; role: MemberRole; tz: string; now: Date }): Promise<DueFacts> {
  const horizon = new Date(a.now.getTime() + VISIT_LEAD_MINUTES * 60_000).toISOString()
  const [tasks, visits, viewer] = await Promise.all([
    db.from('lead_tasks').select('lead_id, due_at').eq('org_id', a.orgId).eq('assigned_to', a.profileId).eq('status', 'open').lte('due_at', a.now.toISOString()).limit(50),
    db.from('site_visits').select('id, lead_id, scheduled_at').eq('org_id', a.orgId).eq('assigned_to', a.profileId).in('status', ['scheduled', 'rescheduled'])
      .gte('scheduled_at', new Date(a.now.getTime() - 15 * 60_000).toISOString()).lte('scheduled_at', horizon).order('scheduled_at').limit(5),
    resolveLeadViewer(a.orgId, a.role, a.profileId),
  ])
  const t = (tasks.data ?? []) as { lead_id: string; due_at: string }[]
  const v = (visits.data ?? []) as { id: string; lead_id: string; scheduled_at: string }[]
  const ids = [...new Set([...t.map((x) => x.lead_id), ...v.map((x) => x.lead_id)])]
  const seen = new Set<string>()
  if (ids.length) {
    const { data: leads } = await db.from('leads').select('id, assigned_to, status').eq('org_id', a.orgId).in('id', ids)
    for (const l of (leads ?? []) as { id: string; assigned_to: string | null; status: string }[]) if (canSeeLead(viewer, l)) seen.add(l.id)
  }
  const mine = t.filter((x) => seen.has(x.lead_id))
  const startOfToday = a.now.getTime() - 30 * 60_000
  return {
    tz: a.tz,
    followUps: { count: mine.length, overdue: mine.filter((x) => Date.parse(x.due_at) < startOfToday).length },
    visits: v.filter((x) => seen.has(x.lead_id)).map((x) => ({ id: x.id, at: x.scheduled_at })),
  }
}

/** Everything phase 2 needs for one person, or nothing at all for a role that may not see pipeline numbers. */
export async function readPersonFacts(db: Db, a: { orgId: string; profileId: string; role: MemberRole; now: Date; want: { achievements: boolean; nudges: boolean } }): Promise<PersonFacts> {
  if (!seesPipeline(a.role) || (!a.want.achievements && !a.want.nudges)) return NO_FACTS
  const own = await getOwnTargetProgress(a.orgId, a.profileId, a.now)
  if (!own.gamificationOn && !a.want.nudges) return { ...NO_FACTS, gamificationOn: false }
  const [unlocks, due] = await Promise.all([
    own.gamificationOn && a.want.achievements ? readUnlocks(db, a.orgId, a.profileId, a.now) : Promise.resolve([]),
    a.want.nudges ? readDue(db, { orgId: a.orgId, profileId: a.profileId, role: a.role, tz: own.tz, now: a.now }) : Promise.resolve(null),
  ])
  const targets: TargetFact[] = a.want.nudges ? own.targets.map((t) => ({ id: t.id, metric: t.metric, period: t.period, amount: t.amount, done: t.done, starts: t.starts, ends: t.ends })) : []
  return { gamificationOn: own.gamificationOn, unlocks, targets, due }
}
