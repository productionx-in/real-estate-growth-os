// app/(dashboard)/[orgSlug]/analytics/mis/page.tsx — the MIS report for a date range on one printable page: totals,
// funnel, sources, team and new leads per day. "Save as PDF" uses the browser's print dialog; the app's navigation
// is left out of the printout. Same access as Reports: roles that see every lead (checked here, on the server).
import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { getCatalogue, memberNames } from '@/lib/dal/report-catalogue'
import { FunnelReport, LeadsReport, SourceReport, TeamReport } from '@/components/analytics/ReportCatalogue'
import { PrintButton } from '@/components/documents/PrintButton'
import { leadScopeOf } from '@/lib/auth/permissions'
import { formatIstTime, rangeQuery, resolveRange } from '@/lib/reports/range'

export const metadata: Metadata = { title: 'MIS report' }
export const dynamic = 'force-dynamic'

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`

export default async function MisPage({ params, searchParams }: { params: Promise<{ orgSlug: string }>; searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const { orgSlug } = await params
  const { org, role } = await getVerifiedWorkspace(orgSlug)
  if (leadScopeOf(role) !== 'all') redirect(`/${orgSlug}`)
  const range = resolveRange(await searchParams)
  const [c, names] = await Promise.all([getCatalogue(org.id, range), memberNames(org.id)])
  const t = c.totals
  const stats = [['Leads created', t.leads.toLocaleString('en-IN')], ['Contacted', t.contacted.toLocaleString('en-IN')], ['Site visit done', t.visited.toLocaleString('en-IN')], ['Booked', t.booked.toLocaleString('en-IN')], ['Booking value', inr(t.value)]]
  const section = 'break-inside-avoid space-y-2'
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 print:max-w-none print:px-0 print:py-0">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={`/${orgSlug}/analytics?report=funnel&${rangeQuery(range)}`} className="text-[13px] font-medium text-brand hover:underline">← Back to reports</Link>
        <div className="flex gap-2">
          <a href={`/api/reports/catalogue?orgId=${org.id}&report=mis&${rangeQuery(range)}`} className="inline-flex min-h-9 items-center rounded-md border border-default bg-surface px-3 text-[13px] font-medium text-foreground hover:bg-surface-hover">Download CSV</a>
          <PrintButton />
        </div>
      </div>
      <header className="border-b border-default pb-4">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-subtle">MIS report</p>
        <h1 className="text-[22px] font-semibold tracking-tight text-foreground">{org.name}</h1>
        <p className="mt-1 text-[13px] text-muted">{range.label} · generated {formatIstTime(new Date())} IST · leads created in the period and what has happened to them so far{c.capped ? ' (first 50,000 leads)' : ''}</p>
      </header>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {stats.map(([k, v]) => (
          <div key={k} className="surface-raised rounded-xl border border-default bg-surface p-3">
            <dt className="text-[12px] text-muted">{k}</dt>
            <dd className="tabular text-[18px] font-semibold text-foreground">{v}</dd>
          </div>
        ))}
      </dl>
      <section className={section}><h2 className="text-[15px] font-semibold">Funnel</h2><FunnelReport c={c} /></section>
      <section className={section}><h2 className="text-[15px] font-semibold">Sources</h2><SourceReport c={c} /></section>
      <section className={section}><h2 className="text-[15px] font-semibold">Team</h2><TeamReport c={c} names={names} /></section>
      <section className={section}><h2 className="text-[15px] font-semibold">New leads per day</h2><LeadsReport c={c} /></section>
    </div>
  )
}
