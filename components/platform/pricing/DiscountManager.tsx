'use client'
// components/platform/pricing/DiscountManager.tsx — Console → Pricing → Discounts & codes: promo codes customers type
// at checkout, and automatic offers (no code). Percent or ₹ off; first invoice, N billing periods or for as long as
// the plan runs; for chosen plans and billing cycles; with dates and a use limit. Each discount is one card with a
// plain-language summary (e.g. "HYDFOUNDER20 · 20% off first annual invoice · 0/10 used"); creating and editing
// happen in a slide-over panel. Pause, resume or archive any time. Saves through the existing pricing API.
import { HintLine } from '@/components/ui'
import { useState } from 'react'
import { Pause, Pencil, Play, Plus, Archive } from 'lucide-react'
import { Alert, Badge, Button, Field, Input, Select } from '@/components/ui'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { Segmented, Switch } from '@/components/ui/switch'
import { DURATION_LABEL, cleanDiscountCode, validateDiscount, type DiscountInput } from '@/lib/pricing/model'
import type { Discount } from '@/lib/dal/pricing-catalogue'
import { discountSummary } from '@/lib/pricing/studio'
import { usePricingAction } from './usePost'

const EMPTY: DiscountInput = { code: '', name: '', publicLabel: '', kind: 'percent', value: 10, planCodes: null, cycles: ['monthly', 'annual'], duration: 'once', periods: null, startsAt: null, endsAt: null, maxRedemptions: null, showOnWebsite: false }
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 16) : '')
const fromLocal = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : null)
const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(iso)) : '')

export function DiscountManager({ initial, planCodes, canEdit }: { initial: Discount[]; planCodes: { code: string; name: string }[]; canEdit: boolean }) {
  const [editing, setEditing] = useState<{ id: string | null; d: DiscountInput } | null>(null)
  const [isCode, setIsCode] = useState(true)
  const { busy, run } = usePricingAction()
  const problem = editing ? validateDiscount({ ...editing.d, code: cleanDiscountCode(editing.d.code) }) : null
  const set = <K extends keyof DiscountInput>(k: K, v: DiscountInput[K]) => setEditing((e) => (e ? { ...e, d: { ...e.d, [k]: v } } : e))
  const open = (id: string | null, d: DiscountInput) => { setEditing({ id, d }); setIsCode(id === null ? true : Boolean(d.code)) }
  const codeMissing = Boolean(editing) && isCode && !(editing!.d.code ?? '').trim()

  async function save() {
    if (!editing) return
    const code = isCode ? editing.d.code?.trim() || null : null
    const ok = await run({ action: 'saveDiscount', id: editing.id, discount: { ...editing.d, code, publicLabel: editing.d.publicLabel || null } }, 'Discount saved.')
    if (ok) setEditing(null)
  }

  return (
    <section className="space-y-3" aria-labelledby="disc-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="disc-h" className="text-[15px] font-semibold">Discounts & codes</h2>
          <HintLine className="text-[13px] text-muted">A promo code is typed by the customer when they buy a plan in the app. An automatic offer needs no code: the best one that fits is applied. Each workspace can use a discount once.</HintLine>
        </div>
        {canEdit && <Button size="sm" onClick={() => open(null, EMPTY)}><Plus aria-hidden /> New discount</Button>}
      </div>

      {initial.length === 0 ? <p className="rounded-2xl border border-dashed border-default p-6 text-center text-[13px] text-muted">No discounts yet.</p> : (
        <ul className="grid gap-3 md:grid-cols-2">
          {initial.map((d) => (
            <li key={d.id} className={`surface-raised flex flex-col gap-3 rounded-2xl border border-default bg-surface p-4 ${d.status === 'active' ? '' : 'opacity-75'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-semibold text-foreground">{d.name}</p>
                  <p className="mt-1 inline-flex max-w-full items-center rounded-full bg-brand-light px-2.5 py-1 text-[12px] font-semibold tabular-nums text-brand">
                    <span className="truncate">{discountSummary(d)}</span>
                  </p>
                </div>
                <Badge tone={d.status === 'active' ? 'success' : 'neutral'}>{d.status === 'active' ? 'Active' : 'Paused'}</Badge>
              </div>
              <p className="text-[12px] text-muted">
                {d.planCodes ? `Plans: ${d.planCodes.map((c) => planCodes.find((p) => p.code === c)?.name ?? c).join(', ')}` : 'All plans'}
                {' · '}{d.startsAt || d.endsAt ? `${day(d.startsAt) || 'now'} – ${day(d.endsAt) || 'no end'}` : 'No end date'}
                {d.showOnWebsite && ' · mentioned on the pricing page'}
              </p>
              {canEdit && (
                <div className="mt-auto flex flex-wrap gap-1 border-t border-default pt-2">
                  <Button size="sm" variant="ghost" onClick={() => open(d.id, d)}><Pencil aria-hidden /> Edit</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run({ action: 'discountStatus', id: d.id, status: d.status === 'active' ? 'paused' : 'active' }, d.status === 'active' ? 'Discount paused.' : 'Discount resumed.')}>
                    {d.status === 'active' ? <><Pause aria-hidden /> Pause</> : <><Play aria-hidden /> Resume</>}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run({ action: 'discountStatus', id: d.id, status: 'archived' }, 'Discount archived.')}><Archive aria-hidden /> Archive</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <Sheet open={Boolean(editing)} onOpenChange={(o) => { if (!o) setEditing(null) }}>
        {editing && (
          <SheetContent title={editing.id ? 'Edit discount' : 'New discount'} description="Applied at checkout in the app. Customers already billed are not affected.">
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Segmented label="Discount type" value={isCode ? 'code' : 'auto'} onChange={(v) => setIsCode(v === 'code')}
                  options={[{ value: 'code', label: 'Promo code' }, { value: 'auto', label: 'Automatic offer' }]} />
                <Segmented label="Amount type" value={editing.d.kind} onChange={(v) => set('kind', v)}
                  options={[{ value: 'percent', label: '% off' }, { value: 'amount', label: '₹ fixed off' }]} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Name (internal)" required><Input value={editing.d.name} maxLength={80} onChange={(e) => set('name', e.target.value)} placeholder="Hyderabad founders" /></Field>
                {isCode && <Field label="Code" required><Input value={editing.d.code ?? ''} maxLength={32} className="font-mono uppercase" onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="HYDFOUNDER20" /></Field>}
                <Field label={editing.d.kind === 'percent' ? 'Percent off' : 'Amount off (₹)'}><Input type="number" min={0} inputMode="decimal" className="tabular-nums" value={editing.d.value || ''} onChange={(e) => set('value', Number(e.target.value))} /></Field>
                <Field label="How long"><Select value={editing.d.duration} onChange={(e) => set('duration', e.target.value as DiscountInput['duration'])}>{(Object.keys(DURATION_LABEL) as DiscountInput['duration'][]).map((k) => <option key={k} value={k}>{DURATION_LABEL[k]}</option>)}</Select></Field>
                {editing.d.duration === 'repeating' && <Field label="Billing periods"><Input type="number" min={1} max={60} value={editing.d.periods ?? ''} onChange={(e) => set('periods', e.target.value ? Math.round(Number(e.target.value)) : null)} /></Field>}
                <Field label="Use limit" hint="Blank = unlimited"><Input type="number" min={1} value={editing.d.maxRedemptions ?? ''} onChange={(e) => set('maxRedemptions', e.target.value ? Math.round(Number(e.target.value)) : null)} /></Field>
                <Field label="Starts (IST)" hint="Blank = now"><Input type="datetime-local" value={toLocal(editing.d.startsAt)} onChange={(e) => set('startsAt', fromLocal(e.target.value))} /></Field>
                <Field label="Ends (IST)" hint="Blank = no end"><Input type="datetime-local" value={toLocal(editing.d.endsAt)} onChange={(e) => set('endsAt', fromLocal(e.target.value))} /></Field>
              </div>
              <fieldset className="space-y-2">
                <legend className="text-[13px] font-semibold">Billing</legend>
                <div className="flex flex-wrap gap-x-6">
                  {(['monthly', 'annual'] as const).map((c) => (
                    <Switch key={c} size="sm" label={c === 'monthly' ? 'Monthly' : 'Annual'} checked={editing.d.cycles.includes(c)}
                      onChange={(on) => set('cycles', on ? [...editing.d.cycles, c] : editing.d.cycles.filter((x) => x !== c))} />
                  ))}
                </div>
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="text-[13px] font-semibold">Plans</legend>
                <Switch size="sm" label="All plans" checked={!editing.d.planCodes} onChange={(on) => set('planCodes', on ? null : [])} />
                {editing.d.planCodes && (
                  <div className="flex flex-wrap gap-1.5">
                    {planCodes.map((p) => {
                      const on = editing.d.planCodes!.includes(p.code)
                      return <button key={p.code} type="button" aria-pressed={on} onClick={() => set('planCodes', on ? editing.d.planCodes!.filter((x) => x !== p.code) : [...editing.d.planCodes!, p.code])}
                        className={`min-h-8 rounded-full border px-3 text-[12px] font-medium transition-colors ${on ? 'border-brand bg-brand-light text-brand' : 'border-default text-muted hover:text-foreground'}`}>{p.name}</button>
                    })}
                  </div>
                )}
              </fieldset>
              <div className="space-y-2">
                <Switch label="Mention on the pricing page" checked={editing.d.showOnWebsite} onChange={(v) => set('showOnWebsite', v)} description="Only shows when public prices are on." />
                {editing.d.showOnWebsite && <Field label="Label for customers" hint="Shown on the website and invoice"><Input value={editing.d.publicLabel ?? ''} maxLength={120} onChange={(e) => set('publicLabel', e.target.value)} placeholder="20% off your first year" /></Field>}
              </div>
              <p className="rounded-xl bg-surface-muted px-3 py-2 text-[12px] font-semibold tabular-nums text-foreground">
                {discountSummary({ ...editing.d, code: isCode ? cleanDiscountCode(editing.d.code) : null, redeemed: initial.find((x) => x.id === editing.id)?.redeemed ?? 0 })}
              </p>
              {problem && <Alert tone="warning">{problem}</Alert>}
              {codeMissing && <Alert tone="warning">Enter the promo code, or choose Automatic offer.</Alert>}
              {editing.d.planCodes && editing.d.planCodes.length === 0 && <Alert tone="warning">Choose at least one plan, or All plans.</Alert>}
              <div className="flex justify-end gap-2 border-t border-default pt-3">
                <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
                <Button onClick={() => void save()} loading={busy} disabled={Boolean(problem) || codeMissing || (editing.d.planCodes?.length === 0)}>Save discount</Button>
              </div>
            </div>
          </SheetContent>
        )}
      </Sheet>
    </section>
  )
}
