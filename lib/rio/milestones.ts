// lib/rio/milestones.ts — Rio Moments phase 2: celebrations and nudges built only from verified rows, plus the queue that
// decides which single moment is shown. Pure and deterministic (no I/O, no AI): every number in the copy is passed in by
// the server from achievement_unlocks / achievement_defs, performance_targets + performance_events, lead_tasks and
// site_visits, and the same input always gives the same moments. Templated, plain sentences; no emoji.
//
// Queue (lower first, one moment at a time): P0 reserved · P1 achievement celebration (central dialog) · P2 introduction ·
// P3 daily hello · P4 progress milestones and due reminders (small non-blocking cards).
import { METRICS, type Metric, type Period } from '@/lib/performance/rules'
import { daysLeft, fmt } from '@/lib/performance/coach'
import { firstNameOf, istDate, MUTE_KEY, MUTE_NUDGES_KEY, ONCE, pickMoment, type Moment, type MomentInput } from '@/lib/rio/moments'
import type { MemberRole } from '@/types/database'

/** Who may be shown pipeline numbers (targets, achievements, reminders): people who work leads, and management. Never read-only or post-sales. */
export const PIPELINE_ROLES: readonly MemberRole[] = ['owner', 'admin', 'manager', 'team_lead', 'sales_exec']
export const seesPipeline = (role: MemberRole | null | undefined) => !!role && PIPELINE_ROLES.includes(role)

/** An unlock is celebrated for this long after it happens, then left alone. */
export const CELEBRATE_DAYS = 3
/** After a progress or reminder card, no other one for this long. */
export const NUDGE_COOLDOWN_MS = 20 * 60_000
export const PROGRESS_STEPS = [50, 75, 90] as const
/** A site visit is announced when it starts within this long. */
export const VISIT_LEAD_MINUTES = 120

export interface UnlockFact {
  key: string; windowStart: string; title: string; xp: number; unlockedAt: string
  /** From the achievement's own definition; absent when it was deleted since. */
  description?: string; metric?: string; threshold?: number; window?: 'all' | 'week' | 'month'
}
export interface TargetFact { id: string; metric: Metric; period: Period; amount: number; done: number; starts: string; ends: string }
export interface DueFacts {
  followUps: { count: number; overdue: number }
  visits: { id: string; at: string }[]
  tz: string
}

// ── wording ────────────────────────────────────────────────────────────────────────────────────────────────────
const PERIOD_ADJ: Record<Period, string> = { day: 'daily', week: 'weekly', month: 'monthly', custom: 'current' }
const UNIT: Record<string, (n: string) => string> = {
  assigned: (n) => `${n} leads assigned`, contacted: (n) => `${n} leads contacted`, follow_ups: (n) => `${n} follow-ups completed`,
  meetings: (n) => `${n} site visits completed`, closed: (n) => `${n} deals closed`, missions: (n) => `${n} daily missions completed`,
  targets: (n) => `${n} targets reached`, xp: (n) => `${n} points earned`,
}
const IN: Record<string, string> = { week: ' in one week', month: ' in one month' }

/** The achievement's own rule in words, e.g. "10 deals closed in one month". Null when the rule is unknown. */
export function milestoneText(u: Pick<UnlockFact, 'metric' | 'threshold' | 'window'>): string | null {
  if (!u.metric || !(typeof u.threshold === 'number' && u.threshold > 0)) return null
  const tail = IN[u.window ?? 'all'] ?? ''
  if (u.metric === 'revenue') return `${fmt('revenue', u.threshold)} booked${tail}`
  const f = UNIT[u.metric]
  return f ? `${f(String(+u.threshold.toFixed(1)))}${tail}` : null
}

const amountText = (metric: Metric, n: number) => (metric === 'revenue' ? fmt('revenue', n) : `${fmt(metric, n)} ${METRICS[metric].unit}`)
const timeOf = (iso: string, tz: string) => new Intl.DateTimeFormat('en-IN', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso))

// ── P1: achievements ───────────────────────────────────────────────────────────────────────────────────────────
export function achievementMoments(unlocks: UnlockFact[], firstName: string, now: Date): Moment[] {
  const out: Moment[] = []
  // Oldest first, so a run of unlocks is told in order, one per check.
  for (const u of [...unlocks].sort((a, b) => Date.parse(a.unlockedAt) - Date.parse(b.unlockedAt))) {
    if (!/^[a-z0-9_]{2,40}$/.test(u.key) || !/^\d{4}-\d{2}-\d{2}$/.test(u.windowStart)) continue
    const age = now.getTime() - Date.parse(u.unlockedAt)
    if (!Number.isFinite(age) || age < -60_000 || age > CELEBRATE_DAYS * 86_400_000) continue
    const facts = [] as { label: string; value: string }[]
    const rule = milestoneText(u)
    if (rule) facts.push({ label: 'Milestone', value: rule })
    if (u.xp > 0) facts.push({ label: 'Reward', value: `${u.xp} points` })
    facts.push({ label: 'Unlocked', value: istDate(new Date(u.unlockedAt)) })
    out.push({
      key: `ach_${u.key}`, kind: 'achievement', priority: 1, periodKey: u.windowStart, expression: 'celebrate', modal: true, confetti: true,
      title: 'Achievement unlocked', headline: u.title, facts,
      body: `Well done, ${firstName}.${u.description ? ` ${u.description}` : ''}`,
      primary: { label: 'View achievements', action: 'link', to: 'achievements' },
    })
  }
  return out
}

// ── P4: progress milestones ────────────────────────────────────────────────────────────────────────────────────
/** The highest of 50 / 75 / 90 that this much progress has reached, or null (below 50, or already at the target). */
export function stepReached(done: number, amount: number): (typeof PROGRESS_STEPS)[number] | null {
  if (!(amount > 0) || done >= amount) return null
  const pct = (done / amount) * 100
  let hit: (typeof PROGRESS_STEPS)[number] | null = null
  for (const s of PROGRESS_STEPS) if (pct >= s) hit = s
  return hit
}

export function progressMoments(targets: TargetFact[], now: Date): { moment: Moment; rank: number }[] {
  const out: { moment: Moment; rank: number }[] = []
  for (const t of targets) {
    const step = stepReached(t.done, t.amount)
    if (!step) continue
    const startDay = istDate(new Date(t.starts))
    const remaining = t.amount - t.done
    const left = Date.parse(t.ends) > now.getTime() ? daysLeft(t.ends, now) : null
    const when = t.period === 'day' || left === null ? '' : ` ${left} day${left === 1 ? '' : 's'} left.`
    out.push({
      rank: 2 + step / 100,
      moment: {
        key: `prog_${t.metric}_${t.period}_${step}`, kind: 'progress', priority: 4, periodKey: startDay, expression: 'happy', modal: false,
        title: `${PERIOD_ADJ[t.period][0].toUpperCase()}${PERIOD_ADJ[t.period].slice(1)} target: ${step}% reached`,
        body: `${amountText(t.metric, t.done)} of ${amountText(t.metric, t.amount)}. ${amountText(t.metric, remaining)} to go.${when}`,
        facts: [{ label: METRICS[t.metric].label, value: `${fmt(t.metric, t.done)} / ${fmt(t.metric, t.amount)}` }],
        primary: { label: 'View progress', action: 'link', to: 'performance' },
      },
    })
  }
  return out
}

// ── P4: due reminders ──────────────────────────────────────────────────────────────────────────────────────────
export function reminderMoments(due: DueFacts, now: Date): { moment: Moment; rank: number }[] {
  const out: { moment: Moment; rank: number }[] = []
  const { count, overdue } = due.followUps
  if (count > 0) {
    const half = new Date(now.getTime() + 330 * 60_000).getUTCHours() < 14 ? 'a' : 'b'
    out.push({
      rank: overdue > 0 ? 6 : 3,
      moment: {
        key: 'due_followups', kind: 'reminder', priority: 4, periodKey: `${istDate(now)}-${half}`, expression: overdue > 0 ? 'concerned' : 'present', modal: false,
        title: `${count} follow-up${count === 1 ? ' is' : 's are'} due`,
        body: overdue > 0 ? `${overdue} of them ${overdue === 1 ? 'is' : 'are'} overdue.` : 'Do them on time while the lead is warm.',
        primary: { label: 'Open today', action: 'link', to: 'today' },
      },
    })
  }
  for (const v of due.visits) {
    const mins = Math.round((Date.parse(v.at) - now.getTime()) / 60_000)
    if (!/^[0-9a-f-]{36}$/i.test(v.id) || mins < -15 || mins > VISIT_LEAD_MINUTES) continue
    out.push({
      rank: 5,
      moment: {
        key: `visit_${v.id.replace(/-/g, '').slice(0, 12).toLowerCase()}`, kind: 'reminder', priority: 4, periodKey: ONCE, expression: 'present', modal: false,
        title: `Site visit at ${timeOf(v.at, due.tz)}`,
        body: mins <= 0 ? 'It is time to meet your visitor.' : `Starts in ${mins} minute${mins === 1 ? '' : 's'}.`,
        primary: { label: 'Open visits', action: 'link', to: 'visits' },
      },
    })
  }
  return out
}

// ── the queue ──────────────────────────────────────────────────────────────────────────────────────────────────
export interface QueueInput extends MomentInput {
  /** Whether this role may be shown pipeline numbers at all (seesPipeline). The server also never fetches them when false. */
  pipeline: boolean
  /** Settings → performance switch for the workspace; off means no achievements. */
  gamificationOn: boolean
  unlocks: UnlockFact[]
  targets: TargetFact[]
  due: DueFacts | null
  nudgesMuted: boolean
  /** When the latest progress or reminder card was shown to this person. */
  lastNudgeAt: string | null
}

/** Every moment that is due now, in the order to show them. The caller shows the first and nothing else. */
export function dueMoments(i: QueueInput): Moment[] {
  if (i.muted || !i.settings.moments) return []
  const has = (m: Moment) => i.delivered.some((d) => d.key === m.key && d.period === m.periodKey)
  const out: Moment[] = []
  const name = i.firstName

  if (i.pipeline && i.gamificationOn && i.settings.celebrations !== false) out.push(...achievementMoments(i.unlocks, name, i.now).filter((m) => !has(m)))

  const base = pickMoment(i)
  if (base) out.push(base)

  const cooling = i.lastNudgeAt !== null && i.now.getTime() - Date.parse(i.lastNudgeAt) < NUDGE_COOLDOWN_MS
  if (i.pipeline && !i.nudgesMuted && i.settings.nudges !== false && !cooling) {
    const nudges = [...progressMoments(i.targets, i.now), ...(i.due ? reminderMoments(i.due, i.now) : [])]
      .filter((n) => !has(n.moment))
      .sort((a, b) => b.rank - a.rank)
    out.push(...nudges.map((n) => n.moment))
  }
  // Stable: priority first; within a priority the order they were pushed (achievements oldest first, nudges by rank).
  return out.map((m, idx) => ({ m, idx })).sort((a, b) => a.m.priority - b.m.priority || a.idx - b.idx).map((x) => x.m)
}

export const isNudge = (m: Pick<Moment, 'kind'>) => m.kind === 'progress' || m.kind === 'reminder'
export { MUTE_KEY, MUTE_NUDGES_KEY, firstNameOf }

// ── the browser's "do not interrupt" rule ──────────────────────────────────────────────────────────────────────
export interface PageState { hidden: boolean; editing: boolean; dialogOpen: boolean; overlayShowing: boolean }
/** A moment is held back while the tab is hidden, the person is typing in a field, a dialog or form sheet is open, or another moment is on screen. */
export const shouldDefer = (s: PageState) => s.hidden || s.editing || s.dialogOpen || s.overlayShowing
