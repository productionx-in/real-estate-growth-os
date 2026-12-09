// app/platform/plot-maps/requests/page.tsx — Console → Map requests (the "Map & Import Queue" for plot maps): layout
// files workspaces sent for a managed set-up. Staff open a request, run Rio's background engine, refine the draft in
// the editor and send a preview; the workspace approves it to go live. Metadata here; file and draft on the request.
import type { Metadata } from 'next'
import Link from 'next/link'
import { getConsoleAccess } from '@/lib/auth/platform'
import { can, type StaffRole } from '@/lib/platform/portal'
import { createServiceClient } from '@/lib/supabase/server'
import { MAP_REQUEST_STATUSES, MAP_STATUS_STAFF, staffMapQueue, type MapRequestStatus } from '@/lib/plots/map-requests'
import { TICKET_LABEL, TICKET_OPEN, TICKET_STATUSES, TICKET_STATUS_LABEL, staffTicketQueue } from '@/lib/plots/map-tickets'
import { MapTicketActions } from '@/components/platform/MapTicketActions'
import { Alert, Badge } from '@/components/ui'
import { FilterTabs, PageHeader, TableCard, Td, Th } from '@/components/platform/ConsoleUI'

export const metadata: Metadata = { title: 'Map requests' }
export const dynamic = 'force-dynamic'

const when = (iso: string | null) => iso ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso)) : '—'
const VIEWS: Record<string, { label: string; statuses: MapRequestStatus[] }> = {
  new: { label: 'New', statuses: ['pending_review'] },
  working: { label: 'In progress', statuses: ['processing'] },
  sent: { label: 'Preview sent', statuses: ['preview_sent'] },
  closed: { label: 'Closed', statuses: ['live', 'rejected', 'cancelled'] },
}
const age = (iso: string) => { const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3_600_000); return h < 24 ? `${h} h` : `${Math.floor(h / 24)} d` }
const MAP_TONE: Record<MapRequestStatus, 'neutral' | 'brand' | 'success' | 'warning' | 'info'> = {
  pending_review: 'warning', processing: 'info', preview_sent: 'brand', live: 'success', rejected: 'neutral', cancelled: 'neutral',
}

export default async function MapRequestsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  if (!can(access.role as StaffRole, 'plotMapSetup')) return <Alert tone="warning">Only the Platform Owner, platform admins and support see map requests.</Alert>
  const { show = 'new' } = await searchParams
  const key = VIEWS[show] || show === 'tickets' ? show : 'new'
  const db = createServiceClient() as never
  const [all, tickets] = await Promise.all([staffMapQueue(db, MAP_REQUEST_STATUSES), staffTicketQueue(db, TICKET_STATUSES)])
  const list = key === 'tickets' ? [] : all.filter((r) => VIEWS[key].statuses.includes(r.status))
  const openTickets = tickets.filter((t) => TICKET_OPEN.includes(t.status))
  return (
    <div className="space-y-5">
      <PageHeader title="Map requests" description="Layout files workspaces sent for a managed plot-map set-up. Run Rio’s background engine, refine the draft in the editor, then send the preview — the workspace approves it to go live. Rio never publishes, links units or changes prices."
        actions={can(access.role as StaffRole, 'importRequests') ? <Link href="/platform/imports" className="text-[13px] font-medium text-brand hover:underline">Import requests</Link> : undefined} />
      <FilterTabs label="Filter" tabs={[
        ...Object.entries(VIEWS).map(([k, v]) => ({ href: `?show=${k}`, label: v.label, count: all.filter((r) => v.statuses.includes(r.status)).length, active: key === k })),
        { href: '?show=tickets', label: 'Live map tickets', count: openTickets.length, active: key === 'tickets' },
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
                <Td className="tabular-nums">{age(t.created_at)}</Td>
                <Td><Badge tone={TICKET_OPEN.includes(t.status) ? 'warning' : 'neutral'}>{TICKET_STATUS_LABEL[t.status]}</Badge></Td>
                <Td>{TICKET_OPEN.includes(t.status) ? <MapTicketActions ticketId={t.id} status={t.status} /> : when(t.closed_at)}</Td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      )) : list.length === 0 ? <p className="text-[13px] text-muted">Nothing here.</p> : (
        <TableCard minWidth={900}>
          <thead><tr><Th>Workspace · project</Th><Th>File</Th><Th>Status</Th><Th>Plots found</Th><Th>Sent</Th><Th>Note</Th></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} className="align-top">
                <Td><Link className="font-medium text-brand hover:underline" href={`/platform/plot-maps/requests/${r.id}`}>{r.orgName}</Link><div className="text-[12px] text-muted">{r.projectName}</div></Td>
                <Td><span className="break-all">{r.file_name}</span>{(r.phase_name || r.tower_name || r.floor_info) && <div className="text-[12px] text-muted">{[r.phase_name, r.tower_name, r.floor_info].filter(Boolean).join(' · ')}</div>}<div className="text-[12px] text-muted">{r.file_kind.toUpperCase()} · {Math.max(1, Math.round(r.file_bytes / 1024))} KB</div></Td>
                <Td><Badge tone={MAP_TONE[r.status]}>{MAP_STATUS_STAFF[r.status]}</Badge></Td>
                <Td className="tabular-nums">{r.engine_report ? (r.engine_report.mode === 'image' ? 'Picture · draw by hand' : r.engine_report.plots ?? 0) : '—'}</Td>
                <Td>{when(r.created_at)}<div className="text-[12px] text-muted">{age(r.created_at)} ago</div></Td>
                <Td className="max-w-xs text-[12px] text-muted">{r.client_message ? <><span className="font-medium text-warning">Changes asked:</span> {r.client_message}</> : r.note ?? '—'}</Td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      )}
    </div>
  )
}
