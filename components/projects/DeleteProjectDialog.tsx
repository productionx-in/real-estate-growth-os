'use client'
// components/projects/DeleteProjectDialog.tsx — owners and admins delete a project. On opening, the server says whether
// anything stops the delete (bookings, deals, site visits, partner arrangements, units on hold / booked / sold); if so
// the dialog explains why and offers "Mark as Completed", which keeps everything. Otherwise the name must be typed to
// confirm. The server checks again on delete (app/api/projects/[projectId], lib/dal/deletion.ts).
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Trash2 } from 'lucide-react'
import { Alert, Button, Field, Input, Skeleton } from '@/components/ui'
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogTrigger } from '@/components/ui/dialog'
import { toast } from '@/components/ui/toast'

type Check = { canDelete: boolean; summary: string | null }

export function DeleteProjectDialog({ projectId, projectName, orgSlug, trigger }: { projectId: string; projectName: string; orgSlug: string; trigger?: React.ReactNode }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [check, setCheck] = useState<Check | null>(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const matches = typed.trim() === projectName.trim()

  async function load() {
    setCheck(null); setError(null)
    try {
      const res = await fetch(`/api/projects/${projectId}/delete-check`, { cache: 'no-store' })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not check this project.'); return }
      setCheck(out)
    } catch { setError('Network error. Please try again.') }
  }

  async function run() {
    setBusy(true); setError(null)
    try {
      const res = await fetch(`/api/projects/${projectId}`, { method: 'DELETE', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmName: typed }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not delete the project.'); if (res.status === 409) setCheck({ canDelete: false, summary: null }); return }
      setOpen(false)
      toast.success(`${projectName} deleted`)
      router.push(`/${orgSlug}/projects`)
      router.refresh()
    } catch { setError('Network error. Please try again.') } finally { setBusy(false) }
  }

  async function complete() {
    setBusy(true); setError(null)
    try {
      const res = await fetch(`/api/projects/${projectId}/complete`, { method: 'POST', cache: 'no-store' })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not mark the project Completed.'); return }
      setOpen(false)
      toast.success(`${projectName} marked Completed`)
      router.refresh()
    } catch { setError('Network error. Please try again.') } finally { setBusy(false) }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) void load(); else { setTyped(''); setError(null) } }}>
      <DialogTrigger asChild>
        {trigger ?? <Button size="sm" variant="ghost"><Trash2 aria-hidden /> Delete project</Button>}
      </DialogTrigger>
      {check && !check.canDelete ? (
        <DialogContent title={`“${projectName}” can’t be deleted`}
          description={check.summary ? `It still has ${check.summary}. Deleting would erase that history.` : 'It still has live business attached.'}>
          <p className="text-[13px] text-muted">Mark it Completed instead: it leaves your active projects, and its units, bookings and reports are kept.</p>
          {error && <Alert tone="danger">{error}</Alert>}
          <DialogFooter>
            <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
            <Button onClick={complete} loading={busy}><CheckCircle2 aria-hidden /> Mark as Completed</Button>
          </DialogFooter>
        </DialogContent>
      ) : (
        <DialogContent title={`Delete “${projectName}”?`}
          description="This removes the project with its towers, units, plot maps and import history. Leads that asked about it are kept (they just lose the project). This can’t be undone.">
          {!check && !error ? (
            <div className="space-y-2" aria-busy="true" aria-label="Checking the project"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-10 w-full" /></div>
          ) : (
            <Field label={`Type ${projectName} to confirm`}>
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            </Field>
          )}
          {error && <Alert tone="danger">{error}</Alert>}
          <DialogFooter>
            <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
            <Button variant="danger" onClick={run} loading={busy} disabled={!matches || !check}>Delete project</Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  )
}
