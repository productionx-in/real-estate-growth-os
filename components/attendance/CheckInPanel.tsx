'use client'
// My site attendance: check in at a project (the phone's location is sent so the server can measure the distance),
// check out, and see my recent records with their approval status. Location is optional: without it the check-in is
// still recorded, flagged "No location" for the reviewer.
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { LogIn, LogOut } from 'lucide-react'
import { Alert, Button, Card, EmptyState, Field, Select, Textarea } from '@/components/ui'
import { formatDuration, workedMinutes } from '@/lib/attendance'
import type { AttendanceRecord } from '@/lib/dal/attendance'
import { ApprovalBadge, GeoBadge, SyncBadge } from './AttendanceBadges'

export const fmtWhen = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

function getFix(): Promise<{ lat: number; lng: number; accuracyM: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(null)
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: p.coords.accuracy }),
      () => resolve(null), // refused or unavailable: check in without a location
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15_000 },
    )
  })
}

export function CheckInPanel({ orgId, projects, canCheckIn }: { orgId: string; projects: { id: string; name: string }[]; canCheckIn: boolean }) {
  const router = useRouter()
  const [records, setRecords] = useState<AttendanceRecord[] | null>(null)
  const [open, setOpen] = useState<AttendanceRecord | null>(null)
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch(`/api/attendance?orgId=${orgId}&view=mine`, { cache: 'no-store' })
    if (!res.ok) { setError('Could not load your attendance.'); setRecords([]); return }
    const j = await res.json()
    setRecords(j.records); setOpen(j.open)
  }, [orgId])

  useEffect(() => { let live = true; void fetch(`/api/attendance?orgId=${orgId}&view=mine`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (!live) return; setRecords(j?.records ?? []); setOpen(j?.open ?? null) }); return () => { live = false } }, [orgId])

  async function checkIn() {
    setBusy(true); setError(null); setNotice(null)
    const fix = await getFix()
    const res = await fetch('/api/attendance/check-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, projectId, ...(fix ?? {}), workNote: note || null }) })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return setError(j.error ?? 'Could not check in.')
    setNote('')
    setNotice(j.geoStatus === 'in_zone' ? 'Checked in. You are on site.' : j.geoStatus === 'out_of_zone' ? 'Checked in, but you are outside the site zone. Your manager will see the distance.' : 'Checked in without a location. Your manager will see that.')
    await load(); router.refresh()
  }

  async function checkOut() {
    setBusy(true); setError(null); setNotice(null)
    const res = await fetch('/api/attendance/check-out', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, workNote: note || null }) })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return setError(j.error ?? 'Could not check out.')
    setNote(''); setNotice('Checked out. Waiting for your manager’s approval.')
    await load(); router.refresh()
  }

  return (
    <div className="space-y-4">
      <Card className="p-4">
        {open ? (
          <div className="space-y-3">
            <div>
              <p className="text-[13px] font-semibold text-foreground">You are checked in at {open.project_name}</p>
              <p className="mt-0.5 text-[12px] text-muted">Since {fmtWhen(open.check_in_at)}</p>
              <div className="mt-2"><GeoBadge status={open.geo_status} distanceM={open.distance_from_site_m} /></div>
            </div>
            <Field label="Work note" hint="What you did on site (optional)."><Textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <Button className="min-h-11 w-full sm:w-auto" loading={busy} onClick={checkOut}><LogOut aria-hidden />Check out</Button>
          </div>
        ) : canCheckIn ? (
          <div className="space-y-3">
            <Field label="Project"><Select value={projectId} onChange={(e) => setProjectId(e.target.value)} disabled={!projects.length}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label="Work note" hint="Optional. Your phone’s location is used to measure the distance to the site."><Textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <Button className="min-h-11 w-full sm:w-auto" loading={busy} disabled={!projectId} onClick={checkIn}><LogIn aria-hidden />Check in</Button>
          </div>
        ) : (
          <p className="text-[13px] text-muted">Your role cannot record site attendance.</p>
        )}
        {error && <Alert tone="danger" className="mt-3">{error}</Alert>}
        {notice && <Alert tone="info" className="mt-3" role="status">{notice}</Alert>}
      </Card>

      <div>
        <h2 className="mb-2 text-[13px] font-semibold text-foreground">My recent attendance</h2>
        {records === null ? <p className="text-[13px] text-muted">Loading…</p> : records.length === 0 ? (
          <EmptyState title="No attendance yet" description="Check in when you reach a site." />
        ) : (
          <ul className="space-y-2">
            {records.map((r) => (
              <li key={r.id}>
                <Card className="p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-foreground">{r.project_name}</p>
                      <p className="text-[12px] text-muted">{fmtWhen(r.check_in_at)} · {formatDuration(workedMinutes(r))}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5"><ApprovalBadge status={r.approval_status} /><GeoBadge status={r.geo_status} distanceM={r.distance_from_site_m} /></div>
                  </div>
                  {r.review_note && r.approval_status !== 'pending' && <p className="mt-2 text-[12px] text-muted">{r.reviewer_name ?? 'Reviewer'}: {r.review_note}</p>}
                  <div className="mt-1.5"><SyncBadge status={r.payroll_sync_status} /></div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
