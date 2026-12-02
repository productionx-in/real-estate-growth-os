'use client'
// components/leads/PaymentMilestones.tsx — a booked buyer's payment schedule as a milestone track (Booking → … →
// Handover): paid / demanded / pending at a glance, the balance, and per milestone "Send demand" (WhatsApp) and
// "Mark paid" (amount + receipt no., then a WhatsApp receipt). Creating a schedule starts from the standard
// construction-linked plan, editable before saving.
import { useState } from 'react'
import { Check, Receipt, Send, Undo2 } from 'lucide-react'
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input } from '@/components/ui'
import { cn } from '@/lib/utils/cn'
import { balance, scheduleAmounts, STANDARD_PLAN, planProblem, type PlanStep } from '@/lib/sales/milestones'
import type { BookingSchedule, Milestone } from '@/lib/dal/milestones'

const inr = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n)
const day = (d: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d))

export function PaymentMilestones({ leadId, leadName, leadPhone, initial, canEdit }: { leadId: string; leadName: string; leadPhone: string | null; initial: BookingSchedule[]; canEdit: boolean }) {
  const [schedules, setSchedules] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  if (!schedules.length) return null

  async function call(method: 'POST' | 'PATCH', body: unknown) {
    setError(null)
    const res = await fetch(`/api/leads/${leadId}/milestones`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const out = await res.json().catch(() => ({}))
    if (!res.ok) { setError(out.error ?? 'Could not save.'); return false }
    setSchedules(out.schedules); return true
  }
  const wa = (text: string) => { if (leadPhone) window.open(`https://wa.me/${leadPhone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`, '_blank', 'noopener') }
  const first = leadName.split(' ')[0]

  return (
    <Card className="rounded-2xl">
      <CardHeader className="px-5 pt-5"><CardTitle className="text-[15px]">Payments &amp; milestones</CardTitle></CardHeader>
      <CardContent className="space-y-5 p-5 pt-3">
        {schedules.map((s) => s.milestones.length ? (
          <Schedule key={s.bookingId} s={s} canEdit={canEdit}
            onDemand={async (m, due) => { if (await call('PATCH', { milestoneId: m.id, action: 'demand', dueDate: due || null })) wa(`Dear ${first}, as per your payment plan for ${s.unitNumber}${s.projectName ? ` at ${s.projectName}` : ''}, the *${m.name}* instalment of *${inr(m.amount)}* is now due${due ? ` by ${day(due)}` : ''}. Booking ${s.bookingNumber}. Thank you.`) }}
            onPaid={async (m, amount, receipt) => { if (await call('PATCH', { milestoneId: m.id, action: 'paid', amount, receiptNo: receipt || null })) wa(`Dear ${first}, we have received *${inr(amount)}* towards the *${m.name}* instalment for ${s.unitNumber} (booking ${s.bookingNumber})${receipt ? `, receipt no. ${receipt}` : ''}. Thank you!`) }}
            onUndo={(m) => void call('PATCH', { milestoneId: m.id, action: 'undo' })} />
        ) : (
          <NewSchedule key={s.bookingId} s={s} canEdit={canEdit} onCreate={(steps) => call('POST', { bookingId: s.bookingId, steps })} />
        ))}
        {error && <p className="text-[12px] text-danger">{error}</p>}
      </CardContent>
    </Card>
  )
}

function Schedule({ s, canEdit, onDemand, onPaid, onUndo }: { s: BookingSchedule; canEdit: boolean; onDemand: (m: Milestone, due: string) => void; onPaid: (m: Milestone, amount: number, receipt: string) => void; onUndo: (m: Milestone) => void }) {
  const b = balance(s.milestones.map((m) => ({ status: m.status, amount: m.amount, paid_amount: m.paidAmount })), s.total)
  const [open, setOpen] = useState<{ id: string; mode: 'demand' | 'paid' } | null>(null)
  const [due, setDue] = useState(''); const [amount, setAmount] = useState(''); const [receipt, setReceipt] = useState('')
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[13px] font-semibold">{s.unitNumber}{s.projectName ? ` · ${s.projectName}` : ''} <span className="font-normal text-muted">· {s.bookingNumber}</span></p>
        <p className="text-[12px] text-muted">Paid <span className="font-semibold text-foreground">{inr(b.paid)}</span> of {inr(s.total)} · Balance <span className="font-semibold text-foreground">{inr(b.balance)}</span></p>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-sunken" role="progressbar" aria-valuenow={b.pctPaid} aria-valuemin={0} aria-valuemax={100} aria-label="Share paid">
        <div className="h-full rounded-full bg-success" style={{ width: `${b.pctPaid}%` }} />
      </div>
      <ol className="relative space-y-2 border-l border-default pl-4">
        {s.milestones.map((m) => (
          <li key={m.id} className="relative">
            <span aria-hidden className={cn('absolute -left-[21px] top-1.5 size-2.5 rounded-full ring-2 ring-[var(--surface)]', m.status === 'paid' ? 'bg-success' : m.status === 'demanded' ? 'bg-warning' : 'bg-[var(--border-strong)]')} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[13px] font-medium">{m.name} <span className="text-muted">· {m.pct}% · {inr(m.amount)}</span></p>
                <p className="text-[11px] text-muted">
                  {m.status === 'paid' ? `Paid ${inr(m.paidAmount ?? m.amount)}${m.paidAt ? ` on ${day(m.paidAt)}` : ''}${m.receiptNo ? ` · ${m.receiptNo}` : ''}` : m.status === 'demanded' ? `Demanded${m.demandedAt ? ` ${day(m.demandedAt)}` : ''}${m.dueDate ? ` · due ${day(m.dueDate)}` : ''}` : m.dueDate ? `Due ${day(m.dueDate)}` : 'Not yet due'}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <Badge tone={m.status === 'paid' ? 'success' : m.status === 'demanded' ? 'warning' : 'neutral'}>{m.status === 'paid' ? 'Paid' : m.status === 'demanded' ? 'Demanded' : 'Pending'}</Badge>
                {canEdit && m.status !== 'paid' && <Button size="sm" variant="ghost" onClick={() => { setOpen({ id: m.id, mode: 'demand' }); setDue(m.dueDate ?? '') }}><Send aria-hidden /> Demand</Button>}
                {canEdit && m.status !== 'paid' && <Button size="sm" variant="secondary" onClick={() => { setOpen({ id: m.id, mode: 'paid' }); setAmount(String(m.amount)); setReceipt('') }}><Check aria-hidden /> Paid</Button>}
                {canEdit && m.status === 'paid' && <Button size="sm" variant="ghost" aria-label={`Undo payment for ${m.name}`} onClick={() => { if (window.confirm('Undo this payment record?')) onUndo(m) }}><Undo2 aria-hidden /></Button>}
              </div>
            </div>
            {open?.id === m.id && (
              <div className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-default p-2">
                {open.mode === 'demand' ? (
                  <><label className="grid gap-1 text-[12px]">Due by<Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="h-9" /></label>
                    <Button size="sm" onClick={() => { onDemand(m, due); setOpen(null) }}><Send aria-hidden /> Send demand on WhatsApp</Button></>
                ) : (
                  <><label className="grid gap-1 text-[12px]">Amount (₹)<Input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} className="h-9 w-36" /></label>
                    <label className="grid gap-1 text-[12px]">Receipt no.<Input value={receipt} onChange={(e) => setReceipt(e.target.value)} className="h-9 w-32" maxLength={40} /></label>
                    <Button size="sm" onClick={() => { onPaid(m, Number(amount) || m.amount, receipt); setOpen(null) }}><Receipt aria-hidden /> Save &amp; send receipt</Button></>
                )}
                <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>Cancel</Button>
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}

function NewSchedule({ s, canEdit, onCreate }: { s: BookingSchedule; canEdit: boolean; onCreate: (steps: PlanStep[]) => Promise<boolean> }) {
  const [steps, setSteps] = useState<PlanStep[]>(STANDARD_PLAN)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const problem = planProblem(steps)
  const amounts = scheduleAmounts(s.total, steps)
  return (
    <div className="space-y-2">
      <p className="text-[13px]"><span className="font-semibold">{s.unitNumber}</span> · {s.bookingNumber} · {inr(s.total)} — no payment schedule yet.</p>
      {canEdit && !editing && <Button size="sm" onClick={() => setEditing(true)}>Create payment schedule</Button>}
      {editing && (
        <div className="space-y-2 rounded-lg border border-default p-3">
          {steps.map((st, n) => (
            <div key={n} className="flex items-center gap-2">
              <Input aria-label="Milestone" value={st.name} onChange={(e) => setSteps(steps.map((x, k) => k === n ? { ...x, name: e.target.value } : x))} className="h-9 flex-1" />
              <Input aria-label="Share %" type="number" min={0} max={100} step="0.5" value={st.pct} onChange={(e) => setSteps(steps.map((x, k) => k === n ? { ...x, pct: Number(e.target.value) } : x))} className="h-9 w-20" />
              <span className="w-28 text-right text-[12px] tabular-nums text-muted">{inr(amounts[n] ?? 0)}</span>
              <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => setSteps(steps.filter((_, k) => k !== n))}>×</Button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSteps([...steps, { name: 'Milestone', stage: 'custom', pct: 0 }])}>+ Add milestone</Button>
            {problem ? <span className="text-[12px] text-danger">{problem}</span> : <span className="text-[12px] text-muted">The booking token counts towards the first milestone.</span>}
          </div>
          <Button size="sm" disabled={!!problem} loading={busy} onClick={async () => { setBusy(true); await onCreate(steps); setBusy(false) }}>Save schedule</Button>
        </div>
      )}
    </div>
  )
}
