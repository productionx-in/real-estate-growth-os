// app/platform/imports/page.tsx — Console → Import requests: PDFs and pictures workspaces sent to Production X to be
// turned into a project + inventory draft. Staff open a request, run Rio's reader, check the draft and send it back;
// the workspace reviews and confirms it themselves. Request metadata here; the file and draft only on the request.
import type { Metadata } from 'next'
import Link from 'next/link'
import { getConsoleAccess } from '@/lib/auth/platform'
import { can, type StaffRole } from '@/lib/platform/portal'
import { createServiceClient } from '@/lib/supabase/server'
import { REQUEST_STATUS_STAFF, staffQueue, type RequestStatus } from '@/lib/import/project-requests'
import { Alert, Badge } from '@/components/ui'
import { FilterTabs, PageHeader, TableCard, Td, Th } from '@/components/platform/ConsoleUI'

export const metadata: Metadata = { title: 'Import requests' }
export const dynamic = 'force-dynamic'

const when = (iso: string | null) => iso ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso)) : '—'
const VIEWS: Record<string, { label: string; statuses: RequestStatus[] }> = {
  new: { label: 'New', statuses: ['pending_review'] },
  prepared: { label: 'Draft prepared', statuses: ['processing'] },
  sent: { label: 'With the client', statuses: ['ready_for_client'] },
  closed: { label: 'Closed', statuses: ['imported', 'rejected', 'cancelled'] },
}
const TONE: Record<RequestStatus, 'neutral' | 'brand' | 'success' | 'warning' | 'info'> = {
  pending_review: 'warning', processing: 'info', ready_for_client: 'brand', imported: 'success', rejected: 'neutral', cancelled: 'neutral',
}

export default async function ImportRequestsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  if (!can(access.role as StaffRole, 'importRequests')) return <Alert tone="warning">Only the Platform Owner, platform admins and support see import requests.</Alert>
  const { show = 'new' } = await searchParams
  const view = VIEWS[show] ?? VIEWS.new
  const db = createServiceClient()
  const all = await staffQueue(db as never, ['pending_review', 'processing', 'ready_for_client', 'imported', 'rejected', 'cancelled'])
  const list = all.filter((r) => view.statuses.includes(r.status))
  return (
    <div className="space-y-5">
      <PageHeader title="Import requests" description="Brochures, rate cards and layout pictures workspaces sent for set-up. Run the reader, check the draft, then send it — the workspace reviews and confirms it. Nothing reaches their inventory without them." />
      <FilterTabs label="Filter" tabs={Object.entries(VIEWS).map(([k, v]) => ({ href: `?show=${k}`, label: v.label, count: all.filter((r) => v.statuses.includes(r.status)).length, active: (VIEWS[show] ? show : 'new') === k }))} />
      {list.length === 0 ? <p className="text-[13px] text-muted">Nothing here.</p> : (
        <TableCard minWidth={860}>
          <thead><tr><Th>Workspace · project</Th><Th>File</Th><Th>Status</Th><Th>Sent</Th><Th>Note</Th></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} className="align-top">
                <Td><Link className="font-medium text-brand hover:underline" href={`/platform/imports/${r.id}`}>{r.orgName}</Link><div className="text-[12px] text-muted">{r.projectName}</div></Td>
                <Td><span className="break-all">{r.file_name}</span><div className="text-[12px] text-muted">{r.file_kind.toUpperCase()} · {Math.max(1, Math.round(r.file_bytes / 1024))} KB</div></Td>
                <Td><Badge tone={TONE[r.status]}>{REQUEST_STATUS_STAFF[r.status]}</Badge></Td>
                <Td>{when(r.created_at)}</Td>
                <Td className="max-w-xs text-[12px] text-muted">{r.note ?? '—'}</Td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      )}
    </div>
  )
}
