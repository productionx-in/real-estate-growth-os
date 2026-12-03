// app/platform/research/page.tsx — Console → Research & client data. Two tabs:
//  • Clients: the customer directory (company, type, city, plan, active projects, onboarding date, owner contact,
//    research status). Platform metadata, not customer business data.
//  • Research leads: anonymised rows from the research_leads view — only workspaces whose owner switched research
//    sharing on AND whose signed agreement is recorded. No buyer name, phone, e-mail, notes or IDs exist in the view.
// Platform Owner always; anyone else only with a researchDataView grant (Console → Staff). Filters and sort live in
// the URL, so "Export CSV" downloads exactly what is on screen (all pages), and every export is audited.
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowDown, ArrowUp, Download, ShieldCheck } from 'lucide-react'
import { getConsoleAccess } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import type { Db, StaffRole } from '@/lib/platform/portal'
import { listClients, listResearchLeads, researchAccess, researchClients } from '@/lib/dal/research'
import {
  AREA_BANDS, BUDGET_BANDS, CLIENT_TYPES, LEAD_SOURCES, PROPERTY_TYPES, RESPONSE_BANDS, SITE_VISITS, STAGES,
  researchStatus,
} from '@/lib/research/schema'
import { Badge, EmptyState } from '@/components/ui'
import { FilterTabs, PageHeader, TableCard, Td, Th } from '@/components/platform/ConsoleUI'
import { AgreementForm, ClientToolbar, LeadToolbar } from '@/components/platform/research/ResearchClient'

export const metadata: Metadata = { title: 'Research & client data' }
export const dynamic = 'force-dynamic'

type SP = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

function qs(sp: SP, changes: Record<string, string | undefined>) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(sp)) { const s = one(v); if (s) p.set(k, s) }
  for (const [k, v] of Object.entries(changes)) { if (v) p.set(k, v); else p.delete(k) }
  const s = p.toString()
  return s ? `?${s}` : ''
}

function SortTh({ sp, col, label, sort, dir }: { sp: SP; col: string; label: string; sort: string; dir: 'asc' | 'desc' }) {
  const active = sort === col
  const next = active && dir === 'asc' ? 'desc' : 'asc'
  return (
    <Th>
      <Link href={`/platform/research${qs(sp, { sort: col, dir: next, page: undefined })}`} aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
        className="inline-flex items-center gap-1 hover:text-foreground">
        {label}{active && (dir === 'asc' ? <ArrowUp aria-hidden className="size-3" /> : <ArrowDown aria-hidden className="size-3" />)}
      </Link>
    </Th>
  )
}

function Pager({ sp, page, total, size }: { sp: SP; page: number; total: number; size: number }) {
  const pages = Math.max(1, Math.ceil(total / size))
  if (pages <= 1) return null
  return (
    <nav aria-label="Pages" className="flex items-center justify-end gap-3 text-[13px] text-muted">
      {page > 1 && <Link className="hover:text-foreground" href={`/platform/research${qs(sp, { page: String(page - 1) })}`}>Previous</Link>}
      <span className="tabular-nums">Page {page} of {pages}</span>
      {page < pages && <Link className="hover:text-foreground" href={`/platform/research${qs(sp, { page: String(page + 1) })}`}>Next</Link>}
    </nav>
  )
}

const L = (m: Record<string, string>, v: string) => m[v] ?? v
const STATUS_TONE = { active: 'success', owner_only: 'warning', agreement_only: 'warning', off: 'neutral' } as const

export default async function ResearchPage({ searchParams }: { searchParams: Promise<SP> }) {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  const db = createServiceClient() as unknown as Db
  const actor = { userId: access.userId, role: access.role as StaffRole }
  const can = await researchAccess(db, actor)
  if (!can.view) notFound()

  const sp = await searchParams
  const tab = one(sp.tab) === 'clients' ? 'clients' : 'leads'
  const base = { ...sp }
  delete base.page

  const tabs = (
    <FilterTabs label="Research views" tabs={[
      { href: '/platform/research', label: 'Research leads', active: tab === 'leads' },
      { href: '/platform/research?tab=clients', label: 'Clients', active: tab === 'clients' },
    ]} />
  )
  const exportHref = `/api/platform/research${qs(base, { tab, format: 'csv' })}`
  const exportLink = can.export
    ? <a href={exportHref} className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-[13px] font-medium text-brand-foreground"><Download aria-hidden className="size-4" />Export CSV</a>
    : null

  if (tab === 'clients') {
    const r = await listClients(db, actor, sp)
    if (!r.success) return <PageHeader title="Research & client data" description={r.error} />
    const { rows, total, filters: f, pageSize } = r.data
    const owner = actor.role === 'super_admin'
    return (
      <div className="space-y-5">
        <PageHeader title="Research & client data" actions={exportLink}
          description="Every customer workspace (demo workspaces left out). The owner contact is the workspace owner's sign-in details." />
        {tabs}
        <ClientToolbar />
        <p className="text-[12px] text-muted tabular-nums">{total} {total === 1 ? 'client' : 'clients'}</p>
        {rows.length === 0 ? <EmptyState title="No clients match these filters" description="Clear a filter to see more." /> : (
          <TableCard minWidth={1300}>
            <thead><tr>
              <SortTh sp={base} col="name" label="Company" sort={f.sort} dir={f.dir} />
              <SortTh sp={base} col="client_type" label="Type" sort={f.sort} dir={f.dir} />
              <SortTh sp={base} col="city" label="City" sort={f.sort} dir={f.dir} />
              <SortTh sp={base} col="plan" label="Plan" sort={f.sort} dir={f.dir} />
              <SortTh sp={base} col="active_projects" label="Active projects" sort={f.sort} dir={f.dir} />
              <SortTh sp={base} col="onboarded_at" label="Onboarded" sort={f.sort} dir={f.dir} />
              <Th>Owner contact</Th><Th>Research data</Th>{owner && <Th>Signed agreement</Th>}
            </tr></thead>
            <tbody>
              {rows.map((c) => {
                const st = researchStatus(c)
                return (
                  <tr key={c.org_id}>
                    <Td className="font-medium">{c.name}{c.lifecycle_state !== 'active' && <span className="ml-1.5 text-[12px] font-normal text-muted">({c.lifecycle_state.replace(/_/g, ' ')})</span>}</Td>
                    <Td>{L(CLIENT_TYPES, c.client_type)}</Td>
                    <Td>{c.city ?? <span className="text-muted">—</span>}</Td>
                    <Td className="capitalize">{c.plan}</Td>
                    <Td className="tabular-nums">{c.active_projects}</Td>
                    <Td className="whitespace-nowrap tabular-nums">{new Date(c.onboarded_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}</Td>
                    <Td className="text-[12px]">
                      <div className="font-medium text-foreground">{c.owner_name ?? '—'}</div>
                      {c.owner_email && <div className="text-muted">{c.owner_email}</div>}
                      {c.owner_phone && <div className="text-muted tabular-nums">{c.owner_phone}</div>}
                    </Td>
                    <Td><Badge tone={STATUS_TONE[st.key]}>{st.label}</Badge></Td>
                    {owner && <Td><AgreementForm orgId={c.org_id} current={c.research_agreement_ref} /></Td>}
                  </tr>
                )
              })}
            </tbody>
          </TableCard>
        )}
        <Pager sp={sp} page={f.page} total={total} size={pageSize} />
      </div>
    )
  }

  const [r, clients] = await Promise.all([listResearchLeads(db, actor, sp), researchClients(db, actor)])
  return (
    <div className="space-y-5">
      <PageHeader title="Research & client data" actions={exportLink}
        description="Anonymised lead attributes from workspaces whose owner switched research sharing on and whose signed agreement is recorded. No buyer names, phone numbers, e-mails or notes are ever included." />
      {tabs}
      <div className="surface-raised flex items-start gap-2.5 rounded-xl border border-default bg-surface px-4 py-3 text-[12px] text-muted">
        <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
        <p>{clients.length} {clients.length === 1 ? 'workspace shares' : 'workspaces share'} research data. A corridor or city with fewer than 5 leads in a workspace shows as “Other”. The research ID cannot be traced back to a lead. Every export is recorded in the audit log.</p>
      </div>
      <LeadToolbar clients={clients} />
      {!r.success ? <p role="alert" className="text-[13px] text-danger">{r.error}</p> : (
        <>
          <p className="text-[12px] text-muted tabular-nums">{r.data.total.toLocaleString('en-IN')} {r.data.total === 1 ? 'lead' : 'leads'}</p>
          {r.data.rows.length === 0 ? (
            <EmptyState title={clients.length ? 'No leads match these filters' : 'No workspace shares research data yet'}
              description={clients.length ? 'Clear a filter to see more.' : 'A workspace appears here once its owner switches research sharing on in Settings → Organisation and its signed agreement is recorded on the Clients tab.'} />
          ) : (
            <TableCard minWidth={1400}>
              <thead><tr>
                <SortTh sp={base} col="created_on" label="Created" sort={r.data.filters.sort} dir={r.data.filters.dir} />
                <SortTh sp={base} col="client_name" label="Client" sort={r.data.filters.sort} dir={r.data.filters.dir} />
                <SortTh sp={base} col="lead_source" label="Source" sort={r.data.filters.sort} dir={r.data.filters.dir} />
                <SortTh sp={base} col="property_type" label="Property" sort={r.data.filters.sort} dir={r.data.filters.dir} />
                <Th>BHK</Th><Th>Area</Th>
                <SortTh sp={base} col="budget_band" label="Budget" sort={r.data.filters.sort} dir={r.data.filters.dir} />
                <Th>Facing</Th>
                <SortTh sp={base} col="corridor" label="Corridor" sort={r.data.filters.sort} dir={r.data.filters.dir} />
                <SortTh sp={base} col="city" label="City" sort={r.data.filters.sort} dir={r.data.filters.dir} />
                <SortTh sp={base} col="stage" label="Stage" sort={r.data.filters.sort} dir={r.data.filters.dir} />
                <SortTh sp={base} col="response_rank" label="First response" sort={r.data.filters.sort} dir={r.data.filters.dir} />
                <SortTh sp={base} col="site_visit" label="Site visit" sort={r.data.filters.sort} dir={r.data.filters.dir} />
              </tr></thead>
              <tbody>
                {r.data.rows.map((x) => (
                  <tr key={x.research_id}>
                    <Td className="whitespace-nowrap tabular-nums">{x.created_on}</Td>
                    <Td className="font-medium">{x.client_name}<span className="ml-1.5 text-[12px] font-normal text-muted">{L(CLIENT_TYPES, x.client_type)}</span></Td>
                    <Td>{L(LEAD_SOURCES, x.lead_source)}</Td>
                    <Td>{L(PROPERTY_TYPES, x.property_type)}</Td>
                    <Td>{x.configuration || <span className="text-muted">—</span>}</Td>
                    <Td className="whitespace-nowrap">{L(AREA_BANDS, x.area_band)}</Td>
                    <Td className="whitespace-nowrap">{L(BUDGET_BANDS, x.budget_band)}</Td>
                    <Td>{x.facing || <span className="text-muted">—</span>}</Td>
                    <Td>{x.corridor}</Td>
                    <Td>{x.city}</Td>
                    <Td>{L(STAGES, x.stage)}</Td>
                    <Td className="whitespace-nowrap">{L(RESPONSE_BANDS, x.response_band)}</Td>
                    <Td>{L(SITE_VISITS, x.site_visit)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableCard>
          )}
          <Pager sp={sp} page={r.data.filters.page} total={r.data.total} size={r.data.pageSize} />
        </>
      )}
    </div>
  )
}
