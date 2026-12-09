// lib/leads/view-filters.ts
// Lead list and board filters: read from the URL or a saved view, written back to the URL, and applied to
// a leads query. Safe to import from client components (no server dependencies).
//
// Visibility is never a filter: applyLeadFilters always applies the viewer's lead scope (own, team,
// booked or all), whatever a URL or a shared view asks for.
import { leadScopeOf, type LeadViewer } from '@/lib/auth/permissions'
import { normalizeTag } from './tags'
import type { LeadPriority, LeadSource, LeadStatus, MemberRole } from '@/types/database'
import { STATUS_ORDER } from './transitions'

// ── Dashboard "focus" lists (also used by the home page) ────────────────────────────────────────────
//   waiting      — open leads nobody has called or messaged yet
//   unassigned   — open leads nobody owns
//   overdue      — open leads whose next follow-up time has passed
//   no_next_step — leads past "new" with nothing scheduled
//   visited      — visited the site, not booked yet
export const CLOSED_STATUSES: LeadStatus[] = ['booked', 'lost', 'junk']
export const IN_PROGRESS: LeadStatus[] = ['contacted', 'qualified', 'site_visit_scheduled', 'site_visited', 'negotiation']

export const FOCI = {
  waiting: 'Waiting for a first call',
  unassigned: 'Nobody assigned',
  overdue: 'Follow-up overdue',
  no_next_step: 'No next step',
  visited: 'Visited, not booked',
} as const
export type Focus = keyof typeof FOCI
export const isFocus = (v: unknown): v is Focus => typeof v === 'string' && Object.prototype.hasOwnProperty.call(FOCI, v)

/** Narrows a leads query to one focus. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Supabase builder generics differ per select()
export function applyFocus<Q extends { is: any; not: any; lt: any; lte: any; in: any; eq: any }>(
  q: Q, focus: Focus, now: Date
): Q {
  const open = `(${CLOSED_STATUSES.join(',')})`
  switch (focus) {
    case 'waiting':
      return q.is('first_action_at', null).not('status', 'in', open)
    case 'unassigned':
      return q.is('assigned_to', null).not('status', 'in', open)
    case 'overdue':
      return q.lt('next_follow_up_at', now.toISOString()).not('status', 'in', open)
    case 'no_next_step':
      return q.in('status', IN_PROGRESS).is('next_follow_up_at', null)
    case 'visited':
      return q.eq('status', 'site_visited')
  }
}

// ── Filters ──────────────────────────────────────────────────────────────────────────────────────────
export const SOURCE_LABELS: Record<LeadSource, string> = {
  website: 'Website',
  meta_ads: 'Meta Ads',
  google_ads: 'Google Ads',
  '99acres': '99acres',
  housing: 'Housing.com',
  magicbricks: 'MagicBricks',
  whatsapp: 'WhatsApp',
  referral: 'Referral',
  walk_in: 'Walk-in',
  csv_import: 'CSV import',
  other: 'Other',
}
export const SOURCES = Object.keys(SOURCE_LABELS) as LeadSource[]
export const PRIORITIES: LeadPriority[] = ['high', 'medium', 'low']
export const CREATED = {
  today: 'Today', yesterday: 'Yesterday', '7d': 'Last 7 days', this_month: 'This month', last_month: 'Last month',
  '30d': 'Last 30 days', '90d': 'Last 90 days',
} as const
export type Created = keyof typeof CREATED
export type Layout = 'list' | 'board'

export interface LeadFilters {
  status?: LeadStatus[]
  source?: LeadSource[]
  priority?: LeadPriority[]
  project?: string
  /** 'me', 'none' (unassigned) or a member's profile id. Ignored for sales executives. */
  assignee?: string
  focus?: Focus
  created?: Created
  /** A date range by the day the lead was added, inclusive, India time (YYYY-MM-DD). Replaces `created` when set. */
  from?: string
  to?: string
  /** One tag (lib/leads/tags.ts). */
  tag?: string
  q?: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function pickList<T extends string>(raw: unknown, allowed: readonly T[]): T[] | undefined {
  const items = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : []
  const keep = allowed.filter((a) => items.some((i) => typeof i === 'string' && i.trim() === a))
  return keep.length ? keep : undefined
}

/** Search text: letters (with their accents and vowel signs), digits, spaces and the characters found in phone numbers and emails only. */
export function cleanSearch(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const q = raw.replace(/[^\p{L}\p{M}\p{N}\s@.+_-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 80)
  return q.length >= 2 ? q : undefined
}

/**
 * Accepts anything (URL values, a stored JSON object) and keeps only valid filters, in a canonical order.
 * Unknown keys and bad values are dropped rather than rejected, so an old link or view still opens.
 */
export function normalizeFilters(raw: unknown): LeadFilters {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const f: LeadFilters = {}
  const status = pickList(r.status, STATUS_ORDER)
  if (status) f.status = status
  const source = pickList(r.source, SOURCES)
  if (source) f.source = source
  const priority = pickList(r.priority, PRIORITIES)
  if (priority) f.priority = priority
  if (typeof r.project === 'string' && UUID.test(r.project)) f.project = r.project.toLowerCase()
  if (typeof r.assignee === 'string' && (r.assignee === 'me' || r.assignee === 'none' || UUID.test(r.assignee))) {
    f.assignee = r.assignee.toLowerCase()
  }
  if (isFocus(r.focus)) f.focus = r.focus
  let from = isoDay(r.from), to = isoDay(r.to)
  if (from && to && from > to) [from, to] = [to, from]
  if (from) f.from = from
  if (to) f.to = to
  if (!from && !to && typeof r.created === 'string' && Object.prototype.hasOwnProperty.call(CREATED, r.created)) f.created = r.created as Created
  const tag = normalizeTag(r.tag)
  if (tag) f.tag = tag
  const q = cleanSearch(r.q)
  if (q) f.q = q
  return f
}

export function isEmpty(f: LeadFilters): boolean {
  return Object.keys(f).length === 0
}

export function sameFilters(a: LeadFilters, b: LeadFilters): boolean {
  return JSON.stringify(normalizeFilters(a)) === JSON.stringify(normalizeFilters(b))
}

type SearchParams = Record<string, string | string[] | undefined>
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

/** Reads the leads page URL. Old links (?scope=my, ?scope=unassigned) keep working. */
export function parseLeadSearch(sp: SearchParams): { filters: LeadFilters; layout: Layout; viewId: string | null } {
  const raw: Record<string, unknown> = {}
  for (const key of ['status', 'source', 'priority', 'project', 'assignee', 'focus', 'created', 'from', 'to', 'tag', 'q']) {
    const v = first(sp[key])
    if (v !== undefined) raw[key] = v
  }
  const scope = first(sp.scope)
  if (!raw.assignee && scope === 'my') raw.assignee = 'me'
  if (!raw.assignee && scope === 'unassigned') raw.assignee = 'none'
  const view = first(sp.view)
  return {
    filters: normalizeFilters(raw),
    layout: first(sp.layout) === 'board' ? 'board' : 'list',
    viewId: view && UUID.test(view) ? view.toLowerCase() : null,
  }
}

/** The query string for a set of filters (canonical, so equal filters give equal URLs). */
export function toLeadSearch(filters: LeadFilters, opts: { layout?: Layout; viewId?: string | null } = {}): string {
  const f = normalizeFilters(filters)
  const p = new URLSearchParams()
  if (opts.viewId) p.set('view', opts.viewId)
  if (opts.layout === 'board') p.set('layout', 'board')
  for (const [k, v] of Object.entries(f)) p.set(k, Array.isArray(v) ? v.join(',') : String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}

/** Who is looking (see LeadViewer in lib/auth/permissions.ts). A team lead's teammates come from resolveLeadViewer. */
export type Viewer = LeadViewer

// ── Dates: leads are filtered by the calendar day they were added, in India time (IST, UTC+05:30, no DST) ──────
const IST_MS = 330 * 60_000
const DAY_MS = 86_400_000
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/

/** A real calendar date as YYYY-MM-DD, or undefined. */
export function isoDay(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const m = ISO_DAY.exec(v.trim())
  if (!m) return undefined
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && +m[1] >= 2000 && +m[1] <= 2100 ? v.trim() : undefined
}
/** Today's date in India for a moment. */
export function istDay(now: Date): string { return new Date(now.getTime() + IST_MS).toISOString().slice(0, 10) }
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
/** Midnight in India at the start of a day, as a UTC instant. */
const istStart = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - IST_MS).toISOString()
/** First and last day of a month (YYYY-MM). */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number)
  return { from: `${month}-01`, to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) }
}

/** The days a preset or a range covers, inclusive (open-ended when one side is missing). */
export function createdDays(f: Pick<LeadFilters, 'created' | 'from' | 'to'>, now: Date): { from?: string; to?: string } {
  if (f.from || f.to) return { from: f.from, to: f.to }
  if (!f.created) return {}
  const today = istDay(now)
  switch (f.created) {
    case 'today': return { from: today, to: today }
    case 'yesterday': { const y = addDays(today, -1); return { from: y, to: y } }
    case 'this_month': return { from: `${today.slice(0, 7)}-01`, to: today }
    case 'last_month': return monthRange(addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7))
    // "Last 7 days" keeps its meaning: the last 7×24 hours.
    default: return {}
  }
}

/** created_at bounds for a query: created_at >= gte AND created_at < lt. */
export function createdBounds(f: Pick<LeadFilters, 'created' | 'from' | 'to'>, now: Date): { gte?: string; lt?: string } {
  if (!f.from && !f.to && f.created && f.created in CREATED_DAYS) {
    return { gte: new Date(now.getTime() - CREATED_DAYS[f.created as keyof typeof CREATED_DAYS] * DAY_MS).toISOString() }
  }
  const d = createdDays(f, now)
  return { gte: d.from ? istStart(d.from) : undefined, lt: d.to ? istStart(addDays(d.to, 1)) : undefined }
}

const fmtDay = (day: string, year: boolean) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
/** Short label for the date filter: "Today", "Sep 2026", "3 – 10 Sep 2026", "From 3 Sep 2026". */
export function createdLabel(f: Pick<LeadFilters, 'created' | 'from' | 'to'>): string | null {
  if (f.from && f.to) {
    const whole = monthRange(f.from.slice(0, 7))
    if (whole.from === f.from && whole.to === f.to) {
      return new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${f.from}T00:00:00Z`))
    }
    if (f.from === f.to) return fmtDay(f.from, true)
    return `${fmtDay(f.from, f.from.slice(0, 4) !== f.to.slice(0, 4))} – ${fmtDay(f.to, true)}`
  }
  if (f.from) return `From ${fmtDay(f.from, true)}`
  if (f.to) return `Until ${fmtDay(f.to, true)}`
  return f.created ? CREATED[f.created] : null
}

const CREATED_DAYS = { '7d': 7, '30d': 30, '90d': 90 } as const

/**
 * Applies filters to a leads query that is already scoped to one organisation.
 * Visibility comes first and cannot be widened by a filter (lib/auth/permissions.ts leadScopeOf):
 * a sales executive sees only their own leads, a team lead their team's, post-sales booked customers.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Supabase builder generics differ per select()
export function applyLeadFilters<Q extends { is: any; not: any; lt: any; lte: any; gte: any; in: any; eq: any; or: any; contains: any }>(
  q: Q, filters: LeadFilters, viewer: Viewer, now: Date
): Q {
  const f = normalizeFilters(filters)
  const scope = leadScopeOf(viewer.role)
  if (scope === 'own') {
    q = q.eq('assigned_to', viewer.profileId)
  } else if (scope === 'team') {
    const team = [...new Set([viewer.profileId, ...(viewer.teamProfileIds ?? [])])]
    // Within the team, the assignee filter can narrow to one person; anything outside the team is ignored.
    const one = f.assignee === 'me' ? viewer.profileId : f.assignee && team.includes(f.assignee) ? f.assignee : null
    q = one ? q.eq('assigned_to', one) : q.in('assigned_to', team)
  } else if (scope === 'booked') {
    q = q.eq('status', 'booked')
    if (f.assignee === 'me') q = q.eq('assigned_to', viewer.profileId)
    else if (f.assignee === 'none') q = q.is('assigned_to', null)
    else if (f.assignee) q = q.eq('assigned_to', f.assignee)
  } else if (f.assignee === 'me') {
    q = q.eq('assigned_to', viewer.profileId)
  } else if (f.assignee === 'none') {
    q = q.is('assigned_to', null)
  } else if (f.assignee) {
    q = q.eq('assigned_to', f.assignee)
  }
  if (f.status) q = q.in('status', f.status)
  if (f.source) q = q.in('source', f.source)
  if (f.priority) q = q.in('priority', f.priority)
  if (f.project) q = q.eq('project_id', f.project)
  const added = createdBounds(f, now)
  if (added.gte) q = q.gte('created_at', added.gte)
  if (added.lt) q = q.lt('created_at', added.lt)
  if (f.focus) q = applyFocus(q, f.focus, now)
  if (f.tag) q = q.contains('tags', [f.tag])
  if (f.q) {
    // cleanSearch removed every character PostgREST treats as syntax (commas, brackets, quotes, backslash,
    // *, %), so the quoted value cannot break out of the filter.
    const like = `"%${f.q}%"`
    q = q.or(`name.ilike.${like},phone.ilike.${like},email.ilike.${like}`)
  }
  return q
}

// ── Saved views: who may change what ───────────────────────────────────────────────────────────────
export const MANAGER_ROLES: MemberRole[] = ['owner', 'admin', 'manager']
export const MAX_VIEWS_PER_PERSON = 30

export interface ViewRef {
  owner_id: string
  shared: boolean
}

/** Can this member see the view at all? (Same rule as the database policy.) */
export function canSeeView(view: ViewRef, viewer: Viewer): boolean {
  return view.owner_id === viewer.profileId || view.shared
}

/**
 * Can this member rename, re-filter, share/unshare or delete the view?
 * Your own view: yes (sharing still needs a manager). A shared view of someone else: managers only.
 */
export function canEditView(view: ViewRef, viewer: Viewer): boolean {
  if (view.owner_id === viewer.profileId) return true
  return view.shared && MANAGER_ROLES.includes(viewer.role)
}

export function canShareViews(role: MemberRole): boolean {
  return MANAGER_ROLES.includes(role)
}
