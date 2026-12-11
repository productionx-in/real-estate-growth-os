// lib/rio/moments.ts — which Rio Moment (if any) to show someone when they open the workspace. Pure and deterministic:
// the same input always gives the same answer, so the server decides, the tests pin it, and nothing here can invent a
// fact. Phase 1 has two kinds of moment and neither reads business data:
//   * an introduction, once ever: "first_login" for a recent member, "meet_rio" for people who were already here;
//   * a short daily greeting, at most once per day (India time), never on the day of an introduction.
// Delivery bookkeeping (what was shown, dismissed, muted) lives in rio_moment_deliveries (migration 20260147).
import type { MemberRole } from '@/types/database'
import type { RioFlash } from './expression'

export const MOMENT_KEYS = ['first_login', 'meet_rio', 'daily_greeting'] as const
export type StaticMomentKey = (typeof MOMENT_KEYS)[number]
/** A moment's identity: a fixed key, or one built from verified data (an achievement, a target milestone, a reminder; lib/rio/milestones.ts). */
export type MomentKey = string
const DYNAMIC_KEY = /^(ach_[a-z0-9_]{2,40}|prog_(assigned|contacted|follow_ups|meetings|closed|revenue)_(day|week|month|custom)_(50|75|90)|due_followups|visit_[0-9a-f]{12})$/
export const isMomentKey = (k: unknown): k is MomentKey => typeof k === 'string' && ((MOMENT_KEYS as readonly string[]).includes(k) || DYNAMIC_KEY.test(k))
/** The row that records "no greetings for me" (every moment), and the one that mutes only progress and reminders. */
export const MUTE_KEY = '*'
export const MUTE_NUDGES_KEY = '*n'
export const ONCE = 'once'
/** A member who joined within this many days gets the first-login introduction; earlier members get "meet Rio". */
export const NEW_MEMBER_DAYS = 14

/** moments: everything; daily: the daily hello; celebrations: achievement dialogs; nudges: progress milestones and reminders. */
export interface RioMomentSettings { moments: boolean; daily: boolean; celebrations: boolean; nudges: boolean }
export const DEFAULT_MOMENT_SETTINGS: RioMomentSettings = { moments: true, daily: true, celebrations: true, nudges: true }

/** Reads the workspace's Rio switches from org_settings.rio; anything unexpected means "on". */
export function momentSettingsFrom(raw: unknown): RioMomentSettings {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return { moments: o.moments !== false, daily: o.daily !== false, celebrations: o.celebrations !== false, nudges: o.nudges !== false }
}

export interface MomentInput {
  now: Date
  firstName: string
  role: MemberRole
  /** Membership start (org_members.joined_at). */
  joinedAt: string | null
  /** What this person has already been shown in this workspace; `day` is the India date it was first shown. */
  delivered: { key: string; period: string; day: string }[]
  settings: RioMomentSettings
  muted: boolean
}
/** Queue order: lower shows first, and only one moment is shown at a time. P0 is reserved for system messages. */
export type MomentPriority = 0 | 1 | 2 | 3 | 4
export type MomentKind = 'achievement' | 'intro' | 'daily' | 'progress' | 'reminder'
/** Where a moment's action goes; the browser adds the workspace prefix, so the server never builds URLs. */
export type MomentRoute = 'performance' | 'achievements' | 'today' | 'visits'
export interface MomentFact { label: string; value: string }
export interface Moment {
  key: MomentKey
  kind: MomentKind
  priority: MomentPriority
  /** Verified numbers behind the moment, shown as label/value rows. Only ever read from the database. */
  facts?: MomentFact[]
  /** The big line of a celebration (the milestone's own title). */
  headline?: string
  /** Light confetti behind a celebration (off for reduced motion in CSS). */
  confetti?: boolean
  /** `once` for an introduction, the India-time date for a daily one. The server derives it; the browser never chooses it. */
  periodKey: string
  expression: RioFlash
  /** An introduction is a dialog; a daily greeting is a small card that leaves on its own. */
  modal: boolean
  title: string
  body: string
  primary: { label: string; action: 'assistant' | 'dismiss' | 'link'; to?: MomentRoute }
}

const IST_OFFSET_MS = 330 * 60_000
/** The calendar date in India, YYYY-MM-DD. */
export function istDate(now: Date): string { return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10) }
export function istHour(now: Date): number { return new Date(now.getTime() + IST_OFFSET_MS).getUTCHours() }
const dayNumber = (now: Date) => Math.floor((now.getTime() + IST_OFFSET_MS) / 86_400_000)

export const firstNameOf = (full: string) => full.trim().split(/\s+/)[0]?.slice(0, 30) || 'there'

const SALES: readonly MemberRole[] = ['sales_exec', 'team_lead', 'post_sales']
const roleLine = (role: MemberRole): string =>
  role === 'owner' || role === 'admin' || role === 'manager'
    ? 'Ask me where a setting lives, how routing works or how to read a report.'
    : SALES.includes(role)
      ? 'Ask me how to log a call, set a follow-up or share a unit with a buyer.'
      : 'Ask me where anything lives and how it works.'

const DAILY: Record<'morning' | 'afternoon' | 'evening', string[]> = {
  morning: ['Good morning, {n}. A fresh day, and I am here if you need a hand.', 'Morning, {n}. Ask me anything about RE by PX as you go.', 'Good morning, {n}. Shout if you get stuck on anything today.'],
  afternoon: ['Good afternoon, {n}. I am here if you need a hand.', 'Afternoon, {n}. Need to find something? Just ask.', 'Hi {n}. Ask me if anything is not where you expect it.'],
  evening: ['Good evening, {n}. Still at it? I am here if you need me.', 'Evening, {n}. Ask me anything before you wrap up.', 'Hi {n}. Quick question before the day ends? I can help.'],
}

export function dailyLine(now: Date, firstName: string): string {
  const h = istHour(now)
  const part = h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'
  const lines = DAILY[part]
  return lines[dayNumber(now) % lines.length].replace('{n}', firstName)
}

/** The one moment to show now, or null. */
export function pickMoment(i: MomentInput): Moment | null {
  if (i.muted || !i.settings.moments) return null
  const has = (key: string) => i.delivered.some((d) => d.key === key)
  const name = i.firstName
  const today = istDate(i.now)

  const introduced = has('first_login') || has('meet_rio')
  if (!introduced) {
    const joined = i.joinedAt ? Date.parse(i.joinedAt) : NaN
    const recent = Number.isFinite(joined) && i.now.getTime() - joined <= NEW_MEMBER_DAYS * 86_400_000
    return recent
      ? { key: 'first_login', kind: 'intro', priority: 2, periodKey: ONCE, expression: 'wave', modal: true,
          title: `Welcome, ${name}`,
          body: `I am Rio, your guide to RE by PX. I will point you to the right place whenever you ask. ${roleLine(i.role)}`,
          primary: { label: 'Ask Rio something', action: 'assistant' } }
      : { key: 'meet_rio', kind: 'intro', priority: 2, periodKey: ONCE, expression: 'present', modal: true,
          title: 'Meet the new Rio',
          body: `Hi ${name}, I have a new look. I still answer questions about RE by PX and point you to the right page. ${roleLine(i.role)}`,
          primary: { label: 'Ask Rio something', action: 'assistant' } }
  }

  if (!i.settings.daily) return null
  // Not on the day someone was introduced, and once per day.
  if (i.delivered.some((d) => d.day === today && (d.key === 'first_login' || d.key === 'meet_rio' || d.key === 'daily_greeting'))) return null
  return { key: 'daily_greeting', kind: 'daily', priority: 3, periodKey: today, expression: 'wave', modal: false,
    title: dailyLine(i.now, name), body: '', primary: { label: 'Ask Rio', action: 'assistant' } }
}
