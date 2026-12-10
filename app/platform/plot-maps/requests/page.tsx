// app/platform/plot-maps/requests/page.tsx — Console → Map requests (the Studio queue for plot maps). Tabs:
// New Uploads · In Progress (incl. previews with the client) · Client Change Requests · Live Issue Reports (tickets
// about live maps) · Published (live and paused maps) · Archived (soft-deleted, 1-click restore) · Closed requests.
// Each row: workspace, project, phase, SLA age and, for maps, the linked-unit count. Never units, prices or buyers.
import type { Metadata } from 'next'
import Link from 'next/link'
import { getConsoleAccess } from '@/lib/auth/platform'
import { can, type StaffRole } from '@/lib/platform/portal'
import { createServiceClient } from '@/lib/supabase/server'
import { MAP_OPEN, MAP_REQUEST_STATUSES, MAP_STATUS_STAFF, staffMapQueue, type MapRequestStatus } from '@/lib/plots/map-requests'
import { TICKET_LABEL, TICKET_OPEN, TICKET_STATUSES, TICKET_STATUS_LABEL, staffTicketQueue } from '@/lib/plots/map-tickets'
import { MapTicketActions } from '@/components/platform/MapTicketActions'
import { MapLayoutActions } from '@/components/platform/MapLayoutActions'
import { staffLayoutQueue } from '@/lib/plots/studio-server'
import { Alert, Badge } from '@/components/ui'
import { PlotMapTabs } from '@/components/platform/PlotMapTabs'
import { FilterTabs, PageHeader, TableCard, Td, Th } from '@/components/platform/ConsoleUI'

export const metadata: Metadata = { title: 'Plot Maps' }
export const dynamic = 'force-dynamic'

const when = (iso: string | null) => iso ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso)) : '—'
type Row = { status: MapRequestStatus; client_message: string | null }
const VIEWS: Record<string, { label: string; match: (r: Row) => boolean }> = {
  new: { label: 'New Uploads', match: (r) => r.status === 'pending_review' && !r.client_message },
  working: { label: 'In Progress', match: (r) => (r.status === 'processing' || r.status === 'preview_sent') && !r.client_message },
  changes: { label: 'Client Change Requests', match: (r) => MAP_OPEN.includes(r.status) && !!r.client_message },
  closed: { label: 'Closed requests', match: (r) => !MAP_OPEN.includes(r.status) },
}
const LAYOUT_VIEWS = { published: ['published', 'paused'], archived: ['archived'] } as const
const hours = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 3_600_000)
const age = (iso: string) => { const h = hours(iso); return h < 24 ? `${h} h` : `${Math.floor(h / 24)} d` }
/** Service clock: within 2 days is on time, within 4 is due, later is late. */
const SlaAge = ({ iso, open }: { iso: string; open: boolean }) => {
  const h = hours(iso)
  return <span className={open ? (h > 96 ? 'font-medium text-danger' : h > 48 ? 'font-medium text-warning' : '') : 'text-muted'}>{age(iso)}</span>
}
const MAP_TONE: Record<MapRequestStatus, 'neutral' | 'brand' | 'success' | 'warning' | 'info'> = {
  pending_review: 'warning', processing: 'info', preview_sent: 'brand', live: 'success', rejected: 'neutral', cancelled: 'neutral',
}

export default async function MapRequestsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  if (!can(access.role as StaffRole, 'plotMapSetup')) return <Alert tone="warning">Only the Platform Owner, platform admins and support see map requests.</Alert>
  const { show = 'new' } = await searchParams
  const key = VIEWS[show] || show === 'tickets' || show in LAYOUT_VIEWS ? show : 'new'
  const db = createServiceClient() as never
  const [all, tickets, layouts] = await Promise.all([staffMapQueue(db, MAP_REQUEST_STATUSES), staffTicketQueue(db, TICKET_STATUSES), staffLayoutQueue(db, ['published', 'paused', 'archived'])])
  const list = VIEWS[key] ? all.filter(VIEWS[key].match) : []
  const openTickets = tickets.filter((t) => TICKET_OPEN.includes(t.status))
  const maps = key in LAYOUT_VIEWS ? layouts.filter((l) => (LAYOUT_VIEWS[key as keyof typeof LAYOUT_VIEWS] as readonly string[]).includes(l.status)) : []
  return (
    <div className="space-y-5">
      <PageHeader title="Plot Maps" description="Layout files workspaces sent for a managed plot-map set-up. Run Rio’s background engine, refine the draft in the editor, then send the preview — the workspace approves it to go live. Rio never publishes, links units or changes prices."
        actions={can(access.role as StaffRole, 'importRequests') ? <Link href="/platform/imports" className="text-[13px] font-medium text-brand hover:underline">Import requests</Link> : undefined} />
      <PlotMapTabs active="requests" />
      <FilterTabs label="Queue" tabs={[
        ...(['new', 'working', 'changes'] as const).map((k) => ({ href: `?show=${k}`, label: VIEWS[k].label, count: all.filter(VIEWS[k].match).length, active: key === k })),
        { href: '?show=tickets', label: 'Live Issue Reports', count: openTickets.length, active: key === 'tickets' },
        { href: '?show=published', label: 'Published', count: layouts.filter((l) => l.status !== 'archived').length, active: key === 'published' },
        { href: '?show=archived', label: 'Archived', count: layouts.filter((l) => l.status === 'archived').length, active: key === 'archived' },
        { href: '?show=closed', label: VIEWS.closed.label, count: all.filter(VIEWS.closed.match).length, active: key === 'closed' },
      ]} />
      {key === 'tickets' ? (tickets.length === 0 ? <p className="text-[13px] text-muted">No tickets about live maps.</p> : (
        <TableCard minWidth={980}>
          <thead><tr><Th>Workspace · project · map</Th><Th>Request</Th><Th>What they said</Th><Th>Age</Th><Th>Status</Th><Th>Action</Th></tr></thead>
          <tbody>
            {tickets.map((t) => (
              <tr key={t.id} className="align-top">
                <Td><span className="font-medium">{t.orgName}</span><div className="text-[12px] text-muted">{t.projectName} · {t.layoutName}</div></Td>
                <Td>{TICKET_LABEL[t.kind]}{t.priority === 'high' && <div><Badge tone="danger">Priority</Badge></div>}</Td>
                <Td className="max-w-sm whitespace-pre-line text-[13px]">{t.message}{t.staff_reply && <div className="mt-1 text-[12px] text-muted">Reply: {t.staff_reply}</div>}</Td>
                <Td className="tabular-nums"><SlaAge iso={t.created_at} open={TICKET_OPEN.includes(t.status)} /></Td>
                <Td><Badge tone={TICKET_OPEN.includes(t.status) ? 'warning' : 'neutral'}>{TICKET_STATUS_LABEL[t.status]}</Badge></Td>
                <Td>{TICKET_OPEN.includes(t.status) ? <MapTicketActions ticketId={t.id} status={t.status} kind={t.kind} layoutId={t.layout_id} layoutStatus={t.layoutStatus}
                  fixEditor={t.version_id && t.status === 'in_progress' ? `/platform/plot-maps/${t.org_id}/${t.project_id}/${t.version_id}` : null} /> : when(t.closed_at)}</Td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      )) : key in LAYOUT_VIEWS ? (maps.length === 0 ? <p className="text-[13px] text-muted">{key === 'archived' ? 'No archived maps.' : 'No published maps.'}</p> : (
        <TableCard minWidth={900}>
          <thead><tr><Th>Workspace · project</Th><Th>Map</Th><Th>Status</Th><Th>Linked units</Th><Th>Since</Th><Th>Action</Th></tr></thead>
          <tbody>
            {maps.map((l) => (
              <tr key={l.id} className="align-top">
                <Td><Link className="font-medium text-brand hover:underline" href={`/platform/plot-maps/${l.org_id}/${l.project_id}`}>{l.orgName}</Link><div className="text-[12px] text-muted">{l.projectName}</div></Td>
                <Td>{l.name}{l.lifecycle_reason && l.status !== 'published' && <div className="max-w-xs text-[12px] text-muted">Reason: {l.lifecycle_reason}</div>}</Td>
                <Td><Badge tone={l.status === 'published' ? 'success' : l.status === 'paused' ? 'warning' : 'neutral'}>{l.status === 'published' ? 'Live' : l.status === 'paused' ? 'Paused' : 'Archived'}</Badge></Td>
                <Td className="tabular-nums">{l.linkedUnits}</Td>
                <Td>{when(l.archived_at ?? l.paused_at ?? l.published_at ?? l.updated_at)}</Td>
                <Td><MapLayoutActions layoutId={l.id} status={l.status} /></Td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      )) : list.length === 0 ? <p className="text-[13px] text-muted">Nothing here.</p> : (
        <TableCard minWidth={900}>
          <thead><tr><Th>Workspace · project</Th><Th>Phase · file</Th><Th>Status</Th><Th>Plots found</Th><Th>SLA age</Th><Th>Note</Th></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} className="align-top">
                <Td><Link className="font-medium text-brand hover:underline" href={`/platform/plot-maps/requests/${r.id}`}>{r.orgName}</Link><div className="text-[12px] text-muted">{r.projectName}</div></Td>
                <Td><span className="break-all">{r.file_name}</span>{(r.phase_name || r.tower_name || r.floor_info) && <div className="text-[12px] text-muted">{[r.phase_name, r.tower_name, r.floor_info].filter(Boolean).join(' · ')}</div>}<div className="text-[12px] text-muted">{r.file_kind.toUpperCase()} · {Math.max(1, Math.round(r.file_bytes / 1024))} KB</div></Td>
                <Td><Badge tone={MAP_TONE[r.status]}>{MAP_STATUS_STAFF[r.status]}</Badge></Td>
                <Td className="tabular-nums">{r.engine_report ? (r.engine_report.mode === 'image' ? 'Picture · draw by hand' : r.engine_report.mode === 'vision' ? `${r.engine_report.plots ?? 0} · AI draft` : r.engine_report.plots ?? 0) : '—'}</Td>
                <Td className="tabular-nums"><SlaAge iso={r.created_at} open={MAP_OPEN.includes(r.status)} /><div className="text-[12px] text-muted">{when(r.created_at)}</div></Td>
                <Td className="max-w-xs text-[12px] text-muted">{r.client_message ? <><span className="font-medium text-warning">Changes asked:</span> {r.client_message}</> : r.note ?? '—'}</Td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      )}
    </div>
  )
}
