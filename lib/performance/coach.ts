// lib/performance/coach.ts — the Performance Coach: a short, ranked list of what to do next, worked out only from a
// person's own numbers (the event ledger, targets, waiting leads, follow-ups). Pure and deterministic: no AI call, so it
// never invents a fact, and the same input always gives the same advice. The page shows it as Rio's coaching.
import { METRICS, type Metric, type Period } from './rules'

export interface CoachTarget { metric: Metric; period: Period; amount: number; done: number; starts: string; ends: string }
export interface CoachInput {
  now: Date
  pendingContacts: number
  upcomingFollowUps: number
  contactedThisWeek: number
  targets: CoachTarget[]
  missions: { title: string; done: number; count: number; xp: number; complete: boolean }[]
  /** Last 30 days of points, oldest first, one entry per day (the last one is today). */
  history: { date: string; xp: number }[]
  xpToNextLevel: number | null
  nextLevelName: string | null
}
export type CoachTone = 'danger' | 'warning' | 'success' | 'info'
export interface CoachPlay {
  id: string
  tone: CoachTone
  title: string
  why: string
  /** Where the action lives; the page adds the workspace prefix. */
  href: 'waiting' | 'today' | null
}

const DAY = 86_400_000
const PERIOD_WORD: Record<Period, string> = { day: 'today', week: 'this week', month: 'this month', custom: 'in this period' }

/** How far through a target's window we are, 0..1. Null when the window is unusable. */
export function elapsedFraction(starts: string, ends: string, now: Date): number | null {
  const a = Date.parse(starts), b = Date.parse(ends)
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return null
  return Math.min(1, Math.max(0, (now.getTime() - a) / (b - a)))
}

/** Whole days left in a target's window, at least 1 while it is open. */
export function daysLeft(ends: string, now: Date): number {
  return Math.max(1, Math.ceil((Date.parse(ends) - now.getTime()) / DAY))
}

/** Days in a row, ending today or yesterday, on which the person earned points. Today may still be empty. */
export function streakDays(history: { date: string; xp: number }[]): number {
  let i = history.length - 1
  if (i >= 0 && history[i].xp === 0) i -= 1
  let n = 0
  while (i >= 0 && history[i].xp > 0) { n += 1; i -= 1 }
  return n
}

export function fmt(metric: Metric, n: number): string {
  const v = Math.max(0, n)
  if (metric === 'revenue') return v >= 1e7 ? `₹${+(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `₹${+(v / 1e5).toFixed(1)} L` : `₹${Math.round(v).toLocaleString('en-IN')}`
  return `${+(+v.toFixed(1))}`
}

export function coach(input: CoachInput, max = 3): CoachPlay[] {
  const plays: (CoachPlay & { rank: number })[] = []
  const add = (rank: number, p: CoachPlay) => plays.push({ ...p, rank })

  if (input.pendingContacts > 0) {
    const n = input.pendingContacts
    add(10, { id: 'waiting', tone: 'danger', href: 'waiting', title: `Call ${n === 1 ? 'your waiting lead' : `your ${n} waiting leads`} first`,
      why: 'Leads reached quickly are far more likely to move forward, and the first contact earns points.' })
  }

  for (const t of input.targets) {
    if (t.done >= t.amount) continue
    const f = elapsedFraction(t.starts, t.ends, input.now)
    if (f === null) continue
    const remaining = t.amount - t.done
    const days = daysLeft(t.ends, input.now)
    const label = METRICS[t.metric].label.toLowerCase()
    const behindBy = f - t.done / t.amount
    const perDay = t.period === 'day' ? null : remaining / days
    const pace = perDay === null ? '' : ` — about ${fmt(t.metric, perDay)} a day for ${days} more day${days === 1 ? '' : 's'}`
    if (behindBy > 0.25) add(8 - behindBy, { id: `target-${t.metric}-${t.period}`, tone: 'danger', href: null, title: `Behind on ${label} ${PERIOD_WORD[t.period]}`, why: `${fmt(t.metric, t.done)} of ${fmt(t.metric, t.amount)} done, ${fmt(t.metric, remaining)} to go${pace}.` })
    else if (behindBy > 0.05) add(6 - behindBy, { id: `target-${t.metric}-${t.period}`, tone: 'warning', href: null, title: `Slightly behind on ${label} ${PERIOD_WORD[t.period]}`, why: `${fmt(t.metric, t.done)} of ${fmt(t.metric, t.amount)} done, ${fmt(t.metric, remaining)} to go${pace}.` })
    else add(2, { id: `target-${t.metric}-${t.period}`, tone: 'success', href: null, title: `On track for ${label} ${PERIOD_WORD[t.period]}`, why: `${fmt(t.metric, t.done)} of ${fmt(t.metric, t.amount)} done${pace}.` })
  }

  const mission = input.missions.find((m) => !m.complete)
  if (mission) add(5, { id: 'mission', tone: 'info', href: null, title: `Today’s mission: ${mission.title}`, why: `${Math.min(mission.done, mission.count)} of ${mission.count} done, worth ${mission.xp} points.` })

  if (input.upcomingFollowUps === 0 && input.contactedThisWeek > 0) {
    add(4, { id: 'no-followups', tone: 'warning', href: 'today', title: 'Nothing is scheduled to follow up', why: 'You spoke to leads this week but have no follow-up booked. Set the next step on each one.' })
  } else if (input.upcomingFollowUps > 0) {
    add(3, { id: 'followups', tone: 'info', href: 'today', title: `${input.upcomingFollowUps} follow-up${input.upcomingFollowUps === 1 ? '' : 's'} coming up`, why: 'Do them on time; late follow-ups are where deals go quiet.' })
  }

  if (input.xpToNextLevel !== null && input.nextLevelName && input.xpToNextLevel > 0 && input.xpToNextLevel <= 50) {
    add(3.5, { id: 'level', tone: 'success', href: null, title: `${input.xpToNextLevel} points from ${input.nextLevelName}`, why: 'One or two follow-ups or a site visit will get you there.' })
  }

  const streak = streakDays(input.history)
  if (streak >= 3) add(1, { id: 'streak', tone: 'success', href: null, title: `${streak}-day streak`, why: 'You have earned points every day. Keep it going today.' })

  if (plays.length === 0) plays.push({ rank: 0, id: 'clear', tone: 'success', href: null, title: 'You are on top of everything', why: 'Follow up a qualified lead to move it towards a booking.' })
  return plays.sort((a, b) => b.rank - a.rank).slice(0, max).map((p) => ({ id: p.id, tone: p.tone, title: p.title, why: p.why, href: p.href }))
}
