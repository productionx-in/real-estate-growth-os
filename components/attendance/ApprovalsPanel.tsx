'use client'
// Approvals queue for owners, admins and managers. Managers see their team (or everyone when they lead no team) and
// decide pending records; only owners and admins can revert a decision, always with a reason. Every decision is audited.
import { useCallback, useEffect, useState } from 'react'
import { Check, History, RotateCcw, X } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, Field, Textarea } from '@/components/ui'
import { Dialog, DialogClose, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { availableDecisions, formatDuration, workedMinutes, type ApprovalStatus } from '@/lib/attendance'
import type { AttendanceRecord } from '@/lib/dal/attendance'
import type { MemberRole } from '@/types/database'
import { ApprovalBadge, GeoBadge, SyncBadge } from './AttendanceBadges'
import { fmtWhen } from './CheckInPanel'

type Trail = { id: string; event: string; actor_name: string | null; from_status: string | null; to_status: string | null; to_sync_status: string | null; reason: string | null; created_at: string }
const FILTERS: { key: ApprovalStatus | 'all'; label: string }[] = [{ key: 'pending', label: 'Pending' }, { key: 'approved', label: 'Approved' }, { key: 'rejected', label: 'Rejected' }, { key: 'all', label: 'All' }]
const EVENT_LABEL: Record<string, string> = { check_in: 'Checked in', check_out: 'Checked out', approved: 'Approved', rejected: 'Rejected', reverted: 'Reverted', sync_queued: 'Queued for payroll', sync_done: 'Marked sent to payroll', sync_reset: 'Payroll sync reset' }

export function ApprovalsPanel({ orgId, role, profileId, canOverride }: { orgId: string; role: MemberRole; profileId: string; canOverride: boolean }) {
  const [filter, setFilter] = useState<ApprovalStatus | 'all'>('pending')
  const [records, setRecords] = useState<AttendanceRecord[] | null>(null)
  const [scope, setScope] = useState<'org' | 'team'>('org')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [dlg, setDlg] = useState<{ rec: AttendanceRecord; to: ApprovalStatus } | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [trail, setTrail] = useState<{ rec: AttendanceRecord; rows: Trail[] } | null>(null)

  const load = useCallback(async (f: ApprovalStatus | 'all') => {
    const res = await fetch(`/api/attendance?orgId=${orgId}&view=review${f === 'all' ? '' : `&status=${f}`}`, { cache: 'no-store' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) { setError(j.error ?? 'Could not load attendance.'); setRecords([]); return }
    setError(null); setRecords(j.records); setScope(j.scope)
  }, [orgId])

  useEffect(() => { let live = true; void fetch(`/api/attendance?orgId=${orgId}&view=review${filter === 'all' ? '' : `&status=${filter}`}`, { cache: 'no-store' }).then(async (r) => ({ ok: r.ok, j: await r.json().catch(() => ({})) })).then(({ ok, j }) => { if (!live) return; if (!ok) { setError(j.error ?? 'Could not load attendance.'); setRecords([]); return } setError(null); setRecords(j.records); setScope(j.scope) }); return () => { live = false } }, [orgId, filter])

  async function submit() {
    if (!dlg) return
    setBusy(true); setError(null)
    const res = await fetch(`/api/attendance/${dlg.rec.id}/review`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, status: dlg.to, reason: reason.trim() || null }) })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return setError(j.error ?? 'Could not save.')
    setDlg(null); setReason('')
    setNotice(j.payrollNeedsUpdate ? 'Reverted. This record was already with payroll, so payroll needs the correction.' : j.event === 'approved' ? 'Approved.' : j.event === 'rejected' ? 'Rejected.' : 'Reverted.')
    await load(filter)
  }

  async function sync(rec: AttendanceRecord, status: 'queued' | 'synced' | 'not_synced') {
    setError(null)
    const res = await fetch(`/api/attendance/${rec.id}/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, status }) })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return setError(j.error ?? 'Could not update payroll status.')
    await load(filter)
  }

  async function showTrail(rec: AttendanceRecord) {
    const res = await fetch(`/api/attendance/${rec.id}/audit?orgId=${orgId}`, { cache: 'no-store' })
    const j = await res.json().catch(() => ({}))
    setTrail({ rec, rows: res.ok ? j.trail : [] })
  }

  const needsReason = dlg ? dlg.rec.approval_status !== 'pending' || dlg.to === 'rejected' : false

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" onClick={() => setFilter(f.key)} aria-pressed={filter === f.key}
            className={`min-h-11 rounded-full border px-4 text-[13px] font-medium ${filter === f.key ? 'border-brand bg-brand-soft text-brand' : 'border-default bg-surface text-muted hover:bg-surface-hover'}`}>{f.label}</button>
        ))}
        <span className="ml-auto text-[12px] text-muted">{scope === 'team' ? 'Your team' : 'Everyone'}</span>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success" role="status">{notice}</Alert>}

      {records === null ? <p className="text-[13px] text-muted">Loading…</p> : records.length === 0 ? (
        <EmptyState title={filter === 'pending' ? 'Nothing waiting' : 'No records'} description={filter === 'pending' ? 'New check-ins appear here for approval.' : 'Nothing matches this filter.'} />
      ) : (
        <ul className="space-y-2">
          {records.map((r) => {
            const next = availableDecisions(role, profileId, r)
            return (
              <li key={r.id}>
                <Card className="p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-foreground">{r.person_name}</p>
                      <p className="truncate text-[12px] text-muted">{r.project_name} · {fmtWhen(r.check_in_at)} · {formatDuration(workedMinutes(r))}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5"><ApprovalBadge status={r.approval_status} /><GeoBadge status={r.geo_status} distanceM={r.distance_from_site_m} /><SyncBadge status={r.payroll_sync_status} /></div>
                  </div>
                  {r.work_note && <p className="mt-2 text-[12px] text-foreground">{r.work_note}</p>}
                  {r.review_note && <p className="mt-1 text-[12px] text-muted">{r.reviewer_name ?? 'Reviewer'}: {r.review_note}</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {next.includes('approved') && <Button size="sm" className="min-h-11" onClick={() => { setDlg({ rec: r, to: 'approved' }); setReason('') }}><Check aria-hidden />{r.approval_status === 'rejected' ? 'Approve instead' : 'Approve'}</Button>}
                    {next.includes('rejected') && <Button size="sm" variant="secondary" className="min-h-11" onClick={() => { setDlg({ rec: r, to: 'rejected' }); setReason('') }}><X aria-hidden />{r.approval_status === 'approved' ? 'Revert to rejected' : 'Reject'}</Button>}
                    {next.includes('pending') && <Button size="sm" variant="ghost" className="min-h-11" onClick={() => { setDlg({ rec: r, to: 'pending' }); setReason('') }}><RotateCcw aria-hidden />Revert to pending</Button>}
                    {canOverride && r.payroll_sync_status === 'reverted_needs_sync' && <Button size="sm" variant="secondary" className="min-h-11" onClick={() => void sync(r, 'not_synced')}>Payroll corrected</Button>}
                    {canOverride && r.approval_status === 'approved' && r.payroll_sync_status === 'queued' && <Button size="sm" variant="secondary" className="min-h-11" onClick={() => void sync(r, 'synced')}>Mark sent</Button>}
                    <Button size="sm" variant="ghost" className="min-h-11" onClick={() => void showTrail(r)}><History aria-hidden />History</Button>
                  </div>
                </Card>
              </li>
            )
          })}
        </ul>
      )}

      <Dialog open={!!dlg} onOpenChange={(o) => { if (!o) { setDlg(null); setError(null) } }}>
        <DialogContent title={dlg ? `${dlg.to === 'approved' ? 'Approve' : dlg.to === 'rejected' ? 'Reject' : 'Revert to pending'} ${dlg.rec.person_name}’s attendance` : ''} description={dlg && dlg.rec.approval_status !== 'pending' ? 'This changes a decision that was already made. It is recorded in the history.' : undefined}>
          {dlg && dlg.rec.geo_status !== 'in_zone' && <Alert tone="warning" className="mb-3">{dlg.rec.geo_status === 'out_of_zone' ? 'This check-in was outside the site zone.' : 'This check-in had no location.'}</Alert>}
          {dlg && dlg.rec.payroll_sync_status !== 'not_synced' && dlg.to !== 'approved' && <Alert tone="warning" className="mb-3">This record was already sent to payroll. Payroll will be marked as needing a correction.</Alert>}
          <Field label={needsReason ? 'Reason' : 'Note (optional)'} required={needsReason}><Textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          {error && <Alert tone="danger" className="mt-3">{error}</Alert>}
          <DialogFooter><DialogClose asChild><Button variant="ghost" className="min-h-11">Cancel</Button></DialogClose><Button className="min-h-11" loading={busy} disabled={needsReason && !reason.trim()} onClick={submit}>Confirm</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!trail} onOpenChange={(o) => { if (!o) setTrail(null) }}>
        <DialogContent title={trail ? `History · ${trail.rec.person_name}` : ''} description="Every change to this record, oldest first.">
          {trail && (trail.rows.length === 0 ? <p className="text-[13px] text-muted">No history.</p> : (
            <ol className="space-y-2">
              {trail.rows.map((t) => (
                <li key={t.id} className="rounded-lg border border-default p-2.5 text-[12px]">
                  <div className="flex flex-wrap items-center gap-2"><Badge tone="neutral">{EVENT_LABEL[t.event] ?? t.event}</Badge><span className="text-muted">{t.actor_name ?? 'System'} · {fmtWhen(t.created_at)}</span></div>
                  {t.reason && <p className="mt-1 text-foreground">{t.reason}</p>}
                </li>
              ))}
            </ol>
          ))}
          <DialogFooter><DialogClose asChild><Button variant="secondary" className="min-h-11">Close</Button></DialogClose></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
