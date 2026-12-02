// lib/dal/home-pulse.ts — the live strip at the top of Home: today's momentum (answered within 5 minutes, visits
// today), the team right now (avatar, on duty / off duty, open work) and the week at a glance (site visits and
// follow-ups per day, Monday to Sunday). Server only; callers have verified the workspace. `profileId` narrows
// everything to one person (sales executives see only their own).
import { createServiceClient } from '@/lib/supabase/server'
import { istDay } from '@/lib/jobs/daily-reports'

export interface HomePulse {
  answeredPct: number | null; newToday: number; visitsToday: number
  team: { profileId: string; name: string; avatarUrl: string | null; onDuty: boolean; open: number }[] | null
  week: { date: string; label: string; visits: number; followUps: number; overdue: number; today: boolean }[]
}

const DAY = 86_400_000
const FIVE_MIN = 5 * 60_000

export async function getHomePulse(orgId: string, profileId: string | null, includeTeam: boolean, now = Date.now()): Promise<HomePulse> {
  const db = createServiceClient()
  const { today, tomorrow } = istDay(now)
  const istDow = new Date(today + 330 * 60_000).getUTCDay() // 0 = Sunday
  const monday = today - ((istDow + 6) % 7) * DAY
  const sunday = monday + 7 * DAY
  const iso = (t: number) => new Date(t).toISOString()

  let leadsQ = db.from('leads').select('created_at, received_at, first_action_at').eq('org_id', orgId).is('merged_into_id', null).gte('created_at', iso(today)).lt('created_at', iso(tomorrow)).limit(5000)
  let visitsQ = db.from('site_visits').select('scheduled_at, status').eq('org_id', orgId).gte('scheduled_at', iso(monday)).lt('scheduled_at', iso(sunday)).neq('status', 'cancelled').limit(5000)
  let tasksQ = db.from('lead_tasks').select('due_at, status').eq('org_id', orgId).eq('status', 'open').gte('due_at', iso(monday)).lt('due_at', iso(sunday)).limit(5000)
  if (profileId) { leadsQ = leadsQ.eq('assigned_to', profileId); visitsQ = visitsQ.eq('assigned_to', profileId); tasksQ = tasksQ.eq('assigned_to', profileId) }
  const [{ data: leads }, { data: visits }, { data: tasks }, team] = await Promise.all([leadsQ, visitsQ, tasksQ, includeTeam && !profileId ? teamNow(orgId) : Promise.resolve(null)])

  const L = (leads ?? []) as { created_at: string; received_at: string | null; first_action_at: string | null }[]
  const answered = L.filter((l) => l.first_action_at && Date.parse(l.first_action_at) - Date.parse(l.received_at ?? l.created_at) <= FIVE_MIN).length
  const week = Array.from({ length: 7 }, (_, i) => {
    const start = monday + i * DAY, end = start + DAY
    const inDay = (t: string) => { const x = Date.parse(t); return x >= start && x < end }
    const dayTasks = (tasks ?? []).filter((t) => inDay(t.due_at as string))
    return {
      date: new Date(start + 330 * 60_000).toISOString().slice(0, 10),
      label: new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(start + 12 * 3_600_000)),
      visits: (visits ?? []).filter((v) => inDay(v.scheduled_at as string)).length,
      followUps: dayTasks.length,
      overdue: dayTasks.filter((t) => Date.parse(t.due_at as string) < now).length,
      today: start === today,
    }
  })
  return { answeredPct: L.length ? Math.round((answered / L.length) * 100) : null, newToday: L.length, visitsToday: week.find((d) => d.today)?.visits ?? 0, team, week }
}

async function teamNow(orgId: string): Promise<HomePulse['team']> {
  const db = createServiceClient()
  const [{ data: members }, { data: duty }, { data: open }] = await Promise.all([
    db.from('org_members').select('profile_id, role, profile:profiles!org_members_profile_id_fkey(full_name, avatar_url)').eq('org_id', orgId).eq('status', 'active').in('role', ['manager', 'team_lead', 'sales_exec']),
    db.from('team_members').select('profile_id, is_on_duty').eq('org_id', orgId),
    db.from('leads').select('assigned_to').eq('org_id', orgId).not('status', 'in', '(booked,lost,junk)').not('assigned_to', 'is', null).limit(10000),
  ])
  const onDuty = new Map<string, boolean>()
  for (const d of (duty ?? []) as { profile_id: string; is_on_duty: boolean }[]) onDuty.set(d.profile_id, (onDuty.get(d.profile_id) ?? false) || d.is_on_duty)
  const openBy = new Map<string, number>()
  for (const l of (open ?? []) as { assigned_to: string }[]) openBy.set(l.assigned_to, (openBy.get(l.assigned_to) ?? 0) + 1)
  return ((members ?? []) as unknown as { profile_id: string; profile: { full_name: string | null; avatar_url: string | null } | null }[])
    .map((m) => ({ profileId: m.profile_id, name: m.profile?.full_name || 'Team member', avatarUrl: m.profile?.avatar_url ?? null, onDuty: onDuty.get(m.profile_id) ?? false, open: openBy.get(m.profile_id) ?? 0 }))
    .sort((a, b) => Number(b.onDuty) - Number(a.onDuty) || b.open - a.open).slice(0, 12)
}
