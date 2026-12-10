import { HintLine } from '@/components/ui'
// app/platform/imports/[requestId]/page.tsx — one import request in the console: the sent file (a 10-minute link,
// only while the request is open), the workspace's note, and the draft Rio's reader prepared — project facts and the
// unit rows, read-only. Staff run the reader, then send the draft or return the request; the workspace edits and
// confirms it. Every action is audited (platform log and the workspace's own log).
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getConsoleAccess } from '@/lib/auth/platform'
import { can, type StaffRole } from '@/lib/platform/portal'
import { createServiceClient } from '@/lib/supabase/server'
import { DraftSchema, KIND_LABEL, AREA_LABEL, reviewDraft } from '@/lib/import/project-draft'
import { OPEN_STATUSES, REQUEST_STATUS_STAFF, getRequest, requestFileUrl } from '@/lib/import/project-requests'
import { Alert, Badge, Card } from '@/components/ui'
import { PageHeader, TableCard, Td, Th } from '@/components/platform/ConsoleUI'
import { ImportRequestActions } from '@/components/platform/ImportRequestActions'

export const metadata: Metadata = { title: 'Import request' }
export const dynamic = 'force-dynamic'

const when = (iso: string | null) => iso ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso)) : '—'

export default async function ImportRequestPage({ params }: { params: Promise<{ requestId: string }> }) {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  if (!can(access.role as StaffRole, 'importRequests')) return <Alert tone="warning">Only the Platform Owner, platform admins and support see import requests.</Alert>
  const { requestId } = await params
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) notFound()
  const db = createServiceClient()
  const r = await getRequest(db as never, requestId)
  if (!r) notFound()
  const [{ data: org }, project, fileUrl] = await Promise.all([
    db.from('organisations').select('name').eq('id', r.org_id).maybeSingle(),
    r.project_id ? db.from('projects').select('name').eq('id', r.project_id).maybeSingle().then((x) => x.data) : Promise.resolve(null),
    requestFileUrl(db as never, r),
  ])
  const parsed = r.draft ? DraftSchema.safeParse(r.draft) : null
  const draft = parsed?.success ? parsed.data : null
  const review = draft ? reviewDraft(draft, { mode: r.project_id ? 'existing' : 'new' }) : null
  const open = OPEN_STATUSES.includes(r.status)
  const flagged = review ? Object.keys(review.units).length : 0
  return (
    <div className="space-y-5">
      <Link href="/platform/imports" className="text-[13px] text-brand hover:underline">← Import requests</Link>
      <PageHeader title={org?.name ?? 'Workspace'} description={`${project?.name ?? 'New project'} · ${r.file_name}`}
        actions={<Badge tone={r.status === 'pending_review' ? 'warning' : r.status === 'ready_for_client' ? 'brand' : 'neutral'}>{REQUEST_STATUS_STAFF[r.status]}</Badge>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="space-y-2 p-4 text-[13px] lg:col-span-1">
          <p><span className="text-muted">Sent</span> {when(r.created_at)}</p>
          <p><span className="text-muted">File</span> {r.file_kind.toUpperCase()} · {Math.max(1, Math.round(r.file_bytes / 1024))} KB</p>
          {fileUrl ? <p><a className="font-medium text-brand hover:underline" href={fileUrl} target="_blank" rel="noopener noreferrer">Open the file</a> <span className="text-muted">(link valid 10 minutes)</span></p>
            : <p className="text-muted">{open ? 'The file is not available.' : 'The file was deleted when the request closed.'}</p>}
          {r.note && <p><span className="text-muted">Workspace note</span><br />{r.note}</p>}
          {r.staff_message && <p><span className="text-muted">Our message</span><br />{r.staff_message}</p>}
          {r.sent_at && <p><span className="text-muted">Sent to client</span> {when(r.sent_at)}</p>}
          {r.closed_at && <p><span className="text-muted">Closed</span> {when(r.closed_at)}</p>}
        </Card>
        <Card className="space-y-3 p-4 lg:col-span-2">
          <h2 className="text-[14px] font-semibold">Actions</h2>
          {open ? <ImportRequestActions requestId={r.id} status={r.status} hasDraft={!!draft} /> : <p className="text-[13px] text-muted">This request is closed.</p>}
          <HintLine className="text-[12px] text-muted">Running the reader counts towards the workspace’s 20 AI reads a day (the same file within 24 hours is free). Text PDFs fall back to the built-in reader if AI is unavailable.</HintLine>
        </Card>
      </div>
      {draft && (
        <div className="space-y-3">
          <Card className="space-y-1 p-4 text-[13px]">
            <h2 className="text-[14px] font-semibold">Draft{r.draft_source === 'local' ? ' — read locally, check carefully' : r.provider ? ` — ${r.provider}` : ''}</h2>
            <p><span className="text-muted">Project</span> {draft.project.name ?? '—'} · {draft.project.kind ? KIND_LABEL[draft.project.kind] : 'type not found'}</p>
            <p><span className="text-muted">Location</span> {[draft.project.location, draft.project.city].filter(Boolean).join(', ') || '—'}</p>
            <p><span className="text-muted">Approval</span> {[draft.project.approvalAuthority, draft.project.approvalNumber].filter(Boolean).join(' ') || '—'}</p>
            <p><span className="text-muted">Base rate</span> {draft.project.baseRate != null ? `₹${draft.project.baseRate.toLocaleString('en-IN')} per ${AREA_LABEL[draft.project.baseRateUnit ?? 'sqft']}` : '—'}</p>
            {draft.notes.length > 0 && <ul className="list-disc pl-4 text-muted">{draft.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
            <p className="pt-1"><strong>{draft.units.length.toLocaleString('en-IN')}</strong> units{flagged ? ` · ${flagged} to check` : ''}{review?.blocking.length ? ` · ${review.blocking.join(' ')}` : ''}</p>
          </Card>
          <TableCard minWidth={760}>
            <thead><tr><Th>#</Th><Th>Unit</Th><Th>Area</Th><Th>Facing</Th><Th>Price (₹)</Th><Th>Status</Th><Th>Check</Th></tr></thead>
            <tbody>
              {draft.units.slice(0, 200).map((u, i) => (
                <tr key={i}>
                  <Td className="tabular-nums text-muted">{i + 1}</Td>
                  <Td>{u.code || '—'}</Td>
                  <Td className="tabular-nums">{u.area != null ? `${u.area} ${AREA_LABEL[u.areaUnit ?? 'sqft']}` : '—'}</Td>
                  <Td>{u.facing ?? '—'}</Td>
                  <Td className="tabular-nums">{u.price != null ? u.price.toLocaleString('en-IN') : '—'}</Td>
                  <Td>{u.status}</Td>
                  <Td className="text-[12px] text-muted">{review?.units[i] ? [...review.units[i].error, ...review.units[i].check].join(' ') : ''}</Td>
                </tr>
              ))}
            </tbody>
          </TableCard>
          {draft.units.length > 200 && <p className="text-[12px] text-muted">Showing the first 200 of {draft.units.length.toLocaleString('en-IN')} units.</p>}
        </div>
      )}
    </div>
  )
}
