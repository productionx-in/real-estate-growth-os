'use client'
// components/platform/PlanRequestQueue.tsx — open plan requests for the RE team: approve as paid (reference
// required), approve on credit (activate now, invoice stays due) or reject (void the invoice). Only these actions
// change a workspace's active plan or limits; the server re-checks the staff role (MFA) and audits every decision.
import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Alert, Badge, Button, Field, Input, Textarea } from '@/components/ui'
import { Dialog, DialogContent, DialogFooter, DialogTrigger } from '@/components/ui/dialog'
import type { PlanDecision, PlanRequestRow } from '@/lib/dal/plan-requests'

const inr = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(paise / 100)
const when = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(iso)) : '—')

const LABEL: Record<PlanDecision, { title: string; button: string; tone: 'primary' | 'secondary' | 'danger'; help: string }> = {
  paid: { title: 'Approve & mark paid', button: 'Approve & mark paid', tone: 'primary', help: 'Records the payment, marks the invoice paid and activates the plan now.' },
  credit: { title: 'Approve on credit', button: 'Activate now (on credit)', tone: 'secondary', help: 'Activates the plan now. The invoice stays due until it is paid.' },
  reject: { title: 'Reject request', button: 'Reject request', tone: 'danger', help: 'Voids the invoice. The workspace keeps its current plan and limits.' },
}

function Decide({ row, decision, canAct }: { row: PlanRequestRow; decision: PlanDecision; canAct: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const l = LABEL[decision]
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null)
    try {
      const res = await fetch(`/api/admin/plan-requests/${row.invoiceId}`, {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, reference: reference || null, note: note || null }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Could not record that decision.')
      setOpen(false); router.refresh()
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant={l.tone === 'primary' ? 'primary' : l.tone === 'danger' ? 'danger' : 'secondary'} disabled={!canAct}>{l.button}</Button>
      </DialogTrigger>
      <DialogContent title={`${l.title} · ${row.orgName}`} description={`${row.requestedPlan} (${row.cycle}) · invoice ${row.invoiceNumber} · ${inr(row.totalPaise)} incl. GST`}>
        <form onSubmit={submit} className="space-y-3">
          <p className="text-[13px] text-muted">{l.help}</p>
          {decision === 'paid' && (
            <Field label="Payment reference" hint="Bank transfer UTR, cheque number or receipt id.">
              <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} required minLength={3} />
            </Field>
          )}
          <Field label="Note (optional)" hint="Kept in the audit log.">
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} />
          </Field>
          {error && <Alert tone="danger">{error}</Alert>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" variant={decision === 'reject' ? 'danger' : 'primary'} disabled={busy || (decision === 'paid' && reference.trim().length < 3)}>
              {busy ? 'Saving…' : l.button}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function PlanRequestQueue({ rows, canAct, showOrg = true }: { rows: PlanRequestRow[]; canAct: boolean; showOrg?: boolean }) {
  if (!rows.length) return <p className="text-[13px] text-muted">No open plan requests.</p>
  return (
    <ul className="divide-y divide-default">
      {rows.map((r) => (
        <li key={r.invoiceId} className="flex flex-col gap-3 py-3 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 space-y-1">
            <p className="text-[14px] font-medium text-foreground">
              {showOrg && <Link href={`/platform/organisations/${r.orgId}`} className="hover:text-brand">{r.orgName}</Link>}
              {showOrg && ' · '}{r.requestedPlan} <span className="text-muted">({r.cycle})</span>
            </p>
            <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
              <Badge tone="warning">Pending approval</Badge>
              <span className="tabular">{inr(r.totalPaise)} incl. GST</span>
              <span>· {r.invoiceNumber}</span>
              <span>· requested {when(r.requestedAt)}</span>
              <span>· now on {r.currentPlan ?? 'no plan'} ({r.currentStatus.replace('_', ' ')})</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Decide row={r} decision="paid" canAct={canAct} />
            <Decide row={r} decision="credit" canAct={canAct} />
            <Decide row={r} decision="reject" canAct={canAct} />
          </div>
        </li>
      ))}
    </ul>
  )
}
