// lib/reports/range.ts — the date range a report covers (Reports → Today, 7 days, 30 days, This quarter, All time,
// Custom). Days are India days (IST). Pure; used by the reports page, the CSV/MIS routes and tests.
//   • "This quarter" is the current Indian financial-year quarter (Apr–Jun, Jul–Sep, Oct–Dec, Jan–Mar).
//   • "All time" starts at the workspace's first lead (the caller passes it); the daily series is capped elsewhere.
//   • Custom: YYYY-MM-DD to YYYY-MM-DD, inclusive, at most 3 years, not in the future.

export const RANGE_KEYS = ['today', '7d', '30d', 'quarter', 'all', 'custom'] as const
export type RangeKey = (typeof RANGE_KEYS)[number]
export const RANGE_LABEL: Record<RangeKey, string> = { today: 'Today', '7d': '7 days', '30d': '30 days', quarter: 'This quarter', all: 'All time', custom: 'Custom' }

const IST_MS = 330 * 60_000
const DAY = 86_400_000
const MAX_CUSTOM_DAYS = 366 * 3

export interface ReportRange { key: RangeKey; from: Date | null; to: Date; label: string; fromDay?: string; toDay?: string }

/** Midnight IST of the India day containing `d`, as a UTC instant. */
export function istMidnight(d: Date): Date {
  const shifted = d.getTime() + IST_MS
  return new Date(shifted - (shifted % DAY) - IST_MS)
}
export const istDayOf = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10)
const dayStart = (ymd: string) => new Date(Date.parse(`${ymd}T00:00:00Z`) - IST_MS)
const validDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v

/** Start of the current Indian FY quarter (IST). */
export function quarterStart(now: Date): Date {
  const ist = new Date(now.getTime() + IST_MS)
  const m = ist.getUTCMonth() // calendar quarters coincide with FY quarters
  const startMonth = m - (m % 3)
  return new Date(Date.UTC(ist.getUTCFullYear(), startMonth, 1) - IST_MS)
}

/** The range for ?range=…&from=…&to=… (unknown or invalid input falls back to 30 days). */
export function resolveRange(q: { range?: string | null; from?: string | null; to?: string | null }, now = new Date()): ReportRange {
  const key = q.range ?? '30d'
  switch (key) {
    case 'today': return { key, from: istMidnight(now), to: now, label: 'Today' }
    case '7d': return { key, from: new Date(now.getTime() - 7 * DAY), to: now, label: 'Last 7 days' }
    case 'quarter': return { key, from: quarterStart(now), to: now, label: 'This quarter' }
    case 'all': return { key, from: null, to: now, label: 'All time' }
    case 'custom': {
      const today = istDayOf(now)
      if (validDay(q.from) && validDay(q.to) && q.from <= q.to && q.to <= today) {
        const from = dayStart(q.from)
        const end = new Date(dayStart(q.to).getTime() + DAY - 1)
        if ((end.getTime() - from.getTime()) / DAY <= MAX_CUSTOM_DAYS) {
          return { key, from, to: end.getTime() > now.getTime() ? now : end, label: `${q.from} to ${q.to}`, fromDay: q.from, toDay: q.to }
        }
      }
      return { key: '30d', from: new Date(now.getTime() - 30 * DAY), to: now, label: 'Last 30 days' }
    }
    default: return { key: '30d', from: new Date(now.getTime() - 30 * DAY), to: now, label: 'Last 30 days' }
  }
}

/** The query string that reproduces a range (for links and downloads). */
export function rangeQuery(r: ReportRange): string {
  return r.key === 'custom' && r.fromDay && r.toDay ? `range=custom&from=${r.fromDay}&to=${r.toDay}` : `range=${r.key}`
}

/** A short file-name part: "30d", "2026-04-01_2026-06-30". */
export const rangeSlug = (r: ReportRange) => (r.key === 'custom' && r.fromDay && r.toDay ? `${r.fromDay}_${r.toDay}` : r.key)

/** "2 Dec 2026, 4:05 pm" in India time. */
export const formatIstTime = (d: Date) =>
  d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
