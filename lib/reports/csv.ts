// lib/reports/csv.ts — catalogue reports as CSV (pure). Values that a spreadsheet would run as a formula (=, +, -, @,
// tab, carriage return at the start) are prefixed with an apostrophe.
import type { Catalogue } from '@/lib/reports/catalogue'

export function cell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const rows = (head: string[], body: unknown[][]) => [head, ...body].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'

export function catalogueCsv(report: 'funnel' | 'sources' | 'team' | 'leads', c: Catalogue, names: Map<string, string>): string {
  switch (report) {
    case 'funnel': return rows(['Stage', 'Leads', '% of previous', '% of enquiries'], c.funnel.map((s) => [s.label, s.count, s.fromPrevious ?? '', s.fromTop ?? '']))
    case 'sources': return rows(['Source', 'Leads', 'Contacted', 'Visited', 'Booked', 'Booking value (INR)', 'Lead to booking %'], c.sources.map((s) => [s.source, s.leads, s.contacted, s.visited, s.booked, s.value, s.bookingRate ?? '']))
    case 'team': return rows(['Person', 'Leads', 'Contacted', 'Contact rate %', 'Visits done', 'Bookings', 'Booking value (INR)'], c.people.map((p) => [p.profileId ? names.get(p.profileId) ?? 'Former member' : 'Unassigned', p.leads, p.contacted, p.contactRate ?? '', p.visited, p.booked, p.value]))
    case 'leads': return rows(['Day (IST)', 'New leads'], c.daily.map((d) => [d.day, d.leads]))
  }
}

/** The MIS pack: one file with a header block and every catalogue report for the range, as titled sections. */
export function misCsv(c: Catalogue & { capped?: boolean }, names: Map<string, string>, meta: { org: string; range: string; generatedAt: string }): string {
  const t = c.totals
  const head = rows(['MIS report', meta.org], [
    ['Period', meta.range], ['Generated (IST)', meta.generatedAt],
    ['Leads created', t.leads], ['Contacted', t.contacted], ['Site visit done', t.visited], ['Booked', t.booked], ['Booking value (INR)', t.value],
    ...(c.capped ? [['Note', 'First 50,000 leads of the period']] : []),
  ])
  const section = (title: string, body: string) => `\r\n${cell(title)}\r\n${body}`
  return head
    + section('Funnel', catalogueCsv('funnel', c, names))
    + section('Sources', catalogueCsv('sources', c, names))
    + section('Team', catalogueCsv('team', c, names))
    + section('New leads per day', catalogueCsv('leads', c, names))
}
