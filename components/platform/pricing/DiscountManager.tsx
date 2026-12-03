'use client'
// components/platform/pricing/DiscountManager.tsx — Console → Pricing → Discounts: codes customers type at checkout,
// and automatic offers (no code). Percent or amount off; first invoice, N billing periods or for as long as the plan
// runs; for chosen plans and billing cycles; with dates and a use limit. Pause, resume or archive any time.
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Alert, Badge, Button, Field, Input, Select } from '@/components/ui'
import { DURATION_LABEL, cleanDiscountCode, validateDiscount, type DiscountInput } from '@/lib/pricing/model'
import type { Discount } from '@/lib/dal/pricing-catalogue'
import { TableCard, Td, Th } from '@/components/platform/ConsoleUI'
import { usePricingAction } from './usePost'

const EMPTY: DiscountInput = { code: '', name: '', publicLabel: '', kind: 'percent', value: 10, planCodes: null, cycles: ['monthly', 'annual'], duration: 'once', periods: null, startsAt: null, endsAt: null, maxRedemptions: null, showOnWebsite: false }
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 16) : '')
const fromLocal = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : null)
const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(iso)) : '')

function summary(d: Discount) {
  const off = d.kind === 'percent' ? `${d.value}% off` : `₹${d.value.toLocaleString('en-IN')} off`
  const len = d.duration === 'repeating' ? `${d.periods} billing periods` : DURATION_LABEL[d.duration].toLowerCase()
  return `${off} · ${len} · ${d.cycles.join(' & ')}`
}

export function DiscountManager({ initial, planCodes, canEdit }: { initial: Discount[]; planCodes: { code: string; name: string }[]; canEdit: boolean }) {
  const [editing, setEditing] = useState<{ id: string | null; d: DiscountInput } | null>(null)
  const { busy, run } = usePricingAction()
  const problem = editing ? validateDiscount({ ...editing.d, code: cleanDiscountCode(editing.d.code) }) : null
  const set = <K extends keyof DiscountInput>(k: K, v: DiscountInput[K]) => setEditing((e) => (e ? { ...e, d: { ...e.d, [k]: v } } : e))

  async function save() {
    if (!editing) return
    const ok = await run({ action: 'saveDiscount', id: editing.id, discount: { ...editing.d, code: editing.d.code?.trim() || null, publicLabel: editing.d.publicLabel || null } }, 'Discount saved.')
    if (ok) setEditing(null)
  }

  return (
    <section className="space-y-3" aria-labelledby="disc-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="disc-h" className="text-[15px] font-semibold">Discounts</h2>
          <p className="text-[13px] text-muted">With a code, customers type it when they buy a plan in the app. Without a code it is an automatic offer: the best one that fits is applied. Each workspace can use a discount once.</p>
        </div>
        {canEdit && !editing && <Button size="sm" onClick={() => setEditing({ id: null, d: EMPTY })}><Plus aria-hidden /> New discount</Button>}
      </div>

      {editing && (
        <div className="surface-raised space-y-3 rounded-2xl border border-default bg-surface p-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Name (internal)" required><Input value={editing.d.name} maxLength={80} onChange={(e) => set('name', e.target.value)} placeholder="Diwali 2026" /></Field>
            <Field label="Code" hint="Blank = automatic offer, no code needed"><Input value={editing.d.code ?? ''} maxLength={32} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="DIWALI20" /></Field>
            <Field label="Label for customers" hint="Shown on the website and invoice"><Input value={editing.d.publicLabel ?? ''} maxLength={120} onChange={(e) => set('publicLabel', e.target.value)} placeholder="20% off your first year" /></Field>
            <Field label="Type"><Select value={editing.d.kind} onChange={(e) => set('kind', e.target.value as DiscountInput['kind'])}><option value="percent">Percentage off</option><option value="amount">Amount off (₹)</option></Select></Field>
            <Field label={editing.d.kind === 'percent' ? 'Percent' : 'Amount (₹)'}><Input type="number" min={0} inputMode="decimal" value={editing.d.value || ''} onChange={(e) => set('value', Number(e.target.value))} /></Field>
            <Field label="How long"><Select value={editing.d.duration} onChange={(e) => set('duration', e.target.value as DiscountInput['duration'])}>{(Object.keys(DURATION_LABEL) as DiscountInput['duration'][]).map((k) => <option key={k} value={k}>{DURATION_LABEL[k]}</option>)}</Select></Field>
            {editing.d.duration === 'repeating' && <Field label="Billing periods"><Input type="number" min={1} max={60} value={editing.d.periods ?? ''} onChange={(e) => set('periods', e.target.value ? Math.round(Number(e.target.value)) : null)} /></Field>}
            <Field label="Starts (IST)" hint="Blank = now"><Input type="datetime-local" value={toLocal(editing.d.startsAt)} onChange={(e) => set('startsAt', fromLocal(e.target.value))} /></Field>
            <Field label="Ends (IST)" hint="Blank = no end"><Input type="datetime-local" value={toLocal(editing.d.endsAt)} onChange={(e) => set('endsAt', fromLocal(e.target.value))} /></Field>
            <Field label="Use limit" hint="Blank = unlimited"><Input type="number" min={1} value={editing.d.maxRedemptions ?? ''} onChange={(e) => set('maxRedemptions', e.target.value ? Math.round(Number(e.target.value)) : null)} /></Field>
          </div>
          <div className="flex flex-wrap gap-5 text-[13px]">
            {(['monthly', 'annual'] as const).map((c) => (
              <label key={c} className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={editing.d.cycles.includes(c)}
                onChange={(e) => set('cycles', e.target.checked ? [...editing.d.cycles, c] : editing.d.cycles.filter((x) => x !== c))} /> {c === 'monthly' ? 'Monthly billing' : 'Annual billing'}</label>
            ))}
            <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={editing.d.showOnWebsite} onChange={(e) => set('showOnWebsite', e.target.checked)} /> Mention on the pricing page</label>
          </div>
          <fieldset>
            <legend className="text-[13px] font-medium">Plans</legend>
            <div className="mt-1 flex flex-wrap gap-3 text-[13px]">
              <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={!editing.d.planCodes} onChange={(e) => set('planCodes', e.target.checked ? null : [])} /> All plans</label>
              {editing.d.planCodes && planCodes.map((p) => (
                <label key={p.code} className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={editing.d.planCodes!.includes(p.code)}
                  onChange={(e) => set('planCodes', e.target.checked ? [...editing.d.planCodes!, p.code] : editing.d.planCodes!.filter((x) => x !== p.code))} /> {p.name}</label>
              ))}
            </div>
          </fieldset>
          {problem && <Alert tone="warning">{problem}</Alert>}
          {editing.d.planCodes && editing.d.planCodes.length === 0 && <Alert tone="warning">Choose at least one plan, or All plans.</Alert>}
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button onClick={() => void save()} loading={busy} disabled={Boolean(problem) || (editing.d.planCodes?.length === 0)}>Save discount</Button></div>
        </div>
      )}

      {initial.length === 0 ? <p className="text-[13px] text-muted">No discounts yet.</p> : (
        <TableCard minWidth={900}>
          <thead><tr><Th>Discount</Th><Th>Code</Th><Th>Terms</Th><Th>Plans</Th><Th>Dates</Th><Th>Used</Th><Th>Status</Th><Th /></tr></thead>
          <tbody>
            {initial.map((d) => (
              <tr key={d.id}>
                <Td><span className="font-medium">{d.name}</span>{d.showOnWebsite && <Badge tone="info" className="ml-2">Website</Badge>}</Td>
                <Td className="font-mono text-[12px]">{d.code ?? <span className="text-muted">automatic</span>}</Td>
                <Td className="text-[13px]">{summary(d)}</Td>
                <Td className="text-[12px]">{d.planCodes ? d.planCodes.join(', ') : 'All'}</Td>
                <Td className="text-[12px] text-muted">{d.startsAt || d.endsAt ? `${day(d.startsAt) || 'now'} – ${day(d.endsAt) || 'no end'}` : 'Always'}</Td>
                <Td>{d.redeemed}{d.maxRedemptions ? ` / ${d.maxRedemptions}` : ''}</Td>
                <Td><Badge tone={d.status === 'active' ? 'success' : 'neutral'}>{d.status === 'active' ? 'Active' : 'Paused'}</Badge></Td>
                <Td>
                  {canEdit && (
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditing({ id: d.id, d })}>Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => void run({ action: 'discountStatus', id: d.id, status: d.status === 'active' ? 'paused' : 'active' }, d.status === 'active' ? 'Discount paused.' : 'Discount resumed.')}>{d.status === 'active' ? 'Pause' : 'Resume'}</Button>
                      <Button size="sm" variant="ghost" onClick={() => void run({ action: 'discountStatus', id: d.id, status: 'archived' }, 'Discount archived.')}>Archive</Button>
                    </div>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      )}
    </section>
  )
}
