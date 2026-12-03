'use client'
// components/platform/pricing/PricingForms.tsx — Console → Pricing: the status bar (public prices, default billing,
// price note) and the "New plan" form.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ExternalLink, Plus } from 'lucide-react'
import { Alert, Button, Field, Input, Select, Textarea } from '@/components/ui'
import { Segmented, Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils/cn'
import type { PricingSettings } from '@/lib/dal/pricing-catalogue'
import { usePricingAction } from './usePost'

/**
 * The strip across the top of Console → Pricing: the public-prices switch (amber "Talk to us" when off, green when on),
 * which billing period the website shows first, the note under the prices, and a link to the live page. Turning
 * prices on asks for confirmation first; everything else saves as soon as it changes.
 */
export function PricingStatusBar({ initial, canEdit }: { initial: PricingSettings; canEdit: boolean }) {
  const [s, setS] = useState(initial)
  const [confirming, setConfirming] = useState(false)
  const { busy, run } = usePricingAction()
  async function save(next: PricingSettings, msg: string) {
    const prev = s
    setS(next)
    if (!(await run({ action: 'settings', ...next }, msg))) setS(prev)
  }
  const live = s.pricesPublished
  return (
    <section aria-label="Website pricing status" className="surface-raised rounded-2xl border border-default bg-surface p-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-3">
          <Switch label="Public prices on website" checked={live} tone="success" disabled={!canEdit || busy}
            onChange={(on) => (on ? setConfirming(true) : void save({ ...s, pricesPublished: false }, 'Prices hidden. The website shows “Talk to us”.'))} />
          <span className={cn('inline-flex min-h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold', live ? 'bg-success-bg text-success' : 'bg-warning-bg text-warning')}>
            <span aria-hidden className={cn('size-1.5 rounded-full', live ? 'bg-success' : 'bg-warning')} />
            {live ? 'ON · Live prices' : 'OFF · Showing “Talk to us”'}
          </span>
        </div>
        <div className="flex items-center gap-2 text-[13px]">
          <span className="text-muted">Default billing</span>
          <Segmented label="Billing shown first on the website" value={s.defaultCycle} disabled={!canEdit || busy}
            options={[{ value: 'annual', label: 'Annual' }, { value: 'monthly', label: 'Monthly' }]}
            onChange={(v) => void save({ ...s, defaultCycle: v }, 'Default billing saved.')} />
        </div>
        <FootnoteInput value={s.footnote ?? ''} disabled={!canEdit || busy} onSave={(f) => void save({ ...s, footnote: f || null }, 'Price note saved.')} />
        <a href="/pricing" target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex min-h-9 items-center gap-1 text-[13px] font-medium text-brand hover:underline">
          View live /pricing <ExternalLink aria-hidden className="size-3.5" />
        </a>
      </div>
      {confirming && (
        <div role="alertdialog" aria-labelledby="pub-h" className="mt-3 rounded-xl border border-warning/30 bg-warning-bg p-3">
          <p id="pub-h" className="text-[13px] font-semibold text-foreground">Show prices on the public website now?</p>
          <p className="mt-0.5 text-[13px] text-muted">Every visible plan with a price shows it immediately on /pricing. “Talk to us” plans stay as they are.</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" loading={busy} onClick={async () => { await save({ ...s, pricesPublished: true }, 'Prices are live on the website.'); setConfirming(false) }}>Yes, publish prices</Button>
            <Button size="sm" variant="secondary" onClick={() => setConfirming(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </section>
  )
}

function FootnoteInput({ value, disabled, onSave }: { value: string; disabled: boolean; onSave: (v: string) => void }) {
  const [v, setV] = useState(value)
  const dirty = v.trim() !== value.trim()
  return (
    <form className="flex min-w-[260px] flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (dirty) onSave(v.trim()) }}>
      <label htmlFor="price-footnote" className="shrink-0 text-[13px] text-muted">Price footnote</label>
      <Input id="price-footnote" value={v} maxLength={300} disabled={disabled} placeholder="e.g. Prices exclude 18% GST" onChange={(e) => setV(e.target.value)} className="h-9" />
      {dirty && <Button type="submit" size="sm" variant="secondary" disabled={disabled}>Save</Button>}
    </form>
  )
}

export function NewPlanForm() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ code: '', name: '', orgType: 'developer', audience: '', description: '' })
  const { busy, run } = usePricingAction()
  if (!open) return <Button size="sm" onClick={() => setOpen(true)}><Plus aria-hidden /> New plan</Button>
  async function save() {
    const ok = await run({ action: 'createPlan', code: f.code, name: f.name, orgType: f.orgType, description: f.description, audience: f.audience,
      isActive: true, publicVisible: false, displayOrder: 100, highlightLabel: null, limitsLabel: null, ctaLabel: 'Talk to us', websiteFeatures: [] }, 'Plan created. Set its prices next.')
    if (ok) router.push(`/platform/pricing/${f.code.trim().toLowerCase()}`)
  }
  return (
    <div className="surface-raised w-full space-y-3 rounded-2xl border border-default bg-surface p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" required><Input value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Growth" /></Field>
        <Field label="Code" required hint="Lower-case, used in links and billing (cannot change later). Not free, starter, growth or enterprise."><Input value={f.code} maxLength={40} onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} placeholder="growth_2027" /></Field>
        <Field label="For"><Select value={f.orgType} onChange={(e) => setF({ ...f, orgType: e.target.value })}><option value="developer">Developers</option><option value="channel_partner">Channel-partner agencies</option></Select></Field>
        <Field label="Who it is for (website)"><Input value={f.audience} maxLength={120} onChange={(e) => setF({ ...f, audience: e.target.value })} /></Field>
        <Field label="Description"><Textarea rows={1} value={f.description} maxLength={300} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </div>
      <Alert tone="info">A new plan starts as “Talk to us” and hidden from the website. Set its prices and switch it on when it is ready.</Alert>
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={() => void save()} loading={busy} disabled={f.name.trim().length < 2 || f.code.length < 2}>Create plan</Button></div>
    </div>
  )
}
