'use client'
// components/platform/pricing/PlanEditor.tsx — Console → Pricing → a plan. Prices: choose the pricing model, the
// monthly / annual set-up, users and limits, with a live preview of what a customer pays at a few team sizes.
// Saving prices creates a new version (customers keep theirs). Display: how the plan shows on the website.
import { useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Alert, Button, Field, Input, Select, Textarea } from '@/components/ui'
import { ANNUAL_LABEL, ANNUAL_MODES, MODEL_LABEL, PRICING_MODELS, annualSaving, quote, rupees, toInput, toStoredPrice, type PriceInput, type StoredPrice } from '@/lib/pricing/model'
import type { CataloguePlan, CatalogueVersion, PlanFeature } from '@/lib/dal/pricing-catalogue'
import { cn } from '@/lib/utils/cn'
import { usePricingAction } from './usePost'

const card = 'surface-raised space-y-4 rounded-2xl border border-default bg-surface p-5'
const num = (v: string) => (v === '' ? 0 : Number(v))
const optNum = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.round(Number(v))))

export function PlanPriceForm({ code, current, canEdit }: { code: string; current: CatalogueVersion | null; canEdit: boolean }) {
  const start: PriceInput = current ? toInput(current) : { model: 'package', monthlyRupees: 0, perUserRupees: 0, users: 5, annualMode: 'months_free', annualValue: 2, monthlyOffered: true, setupFeeRupees: 0 }
  const [p, setP] = useState<PriceInput>(start)
  const [limits, setLimits] = useState({
    maxProjects: current?.maxProjects?.toString() ?? '', maxUnits: current?.maxUnits?.toString() ?? '', maxLeads: current?.maxLeads?.toString() ?? '',
    trialDays: current?.trialDays?.toString() ?? '', features: (current?.features ?? []).join('\n'), changeNote: '',
  })
  const { busy, run } = usePricingAction()
  const result = useMemo(() => toStoredPrice(p), [p])
  const set = <K extends keyof PriceInput>(k: K, v: PriceInput[K]) => setP((x) => ({ ...x, [k]: v }))
  const users = p.model === 'per_user' ? 'Minimum users billed' : p.model === 'fixed' ? 'Users allowed' : 'Users included'

  async function save() {
    await run({ action: 'savePrices', code, price: p, limits: {
      maxProjects: optNum(limits.maxProjects), maxUnits: optNum(limits.maxUnits), maxLeads: optNum(limits.maxLeads),
      trialDays: limits.trialDays.trim() ? Math.min(90, Math.max(1, Math.round(Number(limits.trialDays)))) : null,
      features: limits.features.split('\n').map((s) => s.trim()).filter(Boolean), changeNote: limits.changeNote || null,
    } }, 'Prices saved as a new version.')
  }

  return (
    <section className={card} aria-labelledby="price-h">
      <div>
        <h2 id="price-h" className="text-[15px] font-semibold">Prices</h2>
        <p className="text-[13px] text-muted">Amounts in rupees, before GST. Saving creates version {(current?.version ?? 0) + 1}; {current?.subscribers ? `the ${current.subscribers} customer(s) on v${current.version} keep their price.` : 'nobody is on the current version yet.'}</p>
      </div>
      <fieldset disabled={!canEdit} className="space-y-4">
        <div role="radiogroup" aria-label="Pricing model" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {PRICING_MODELS.map((m) => (
            <button key={m} type="button" role="radio" aria-checked={p.model === m} onClick={() => set('model', m)}
              className={cn('rounded-xl border p-3 text-left', p.model === m ? 'border-brand bg-brand-light' : 'border-default hover:bg-surface-hover')}>
              <span className="block text-[13px] font-semibold">{MODEL_LABEL[m].label}</span>
              <span className="mt-0.5 block text-[12px] text-muted">{MODEL_LABEL[m].help}</span>
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={users}><Input type="number" min={1} inputMode="numeric" value={p.users} onChange={(e) => set('users', Math.round(num(e.target.value)))} /></Field>
          {(p.model === 'package' || p.model === 'fixed') && <Field label="Monthly package price (₹)"><Input type="number" min={0} inputMode="decimal" value={p.monthlyRupees || ''} onChange={(e) => set('monthlyRupees', num(e.target.value))} /></Field>}
          {p.model === 'package' && <Field label="Each extra user / month (₹)"><Input type="number" min={0} inputMode="decimal" value={p.perUserRupees || ''} onChange={(e) => set('perUserRupees', num(e.target.value))} /></Field>}
          {p.model === 'per_user' && <Field label="Price per user / month (₹)"><Input type="number" min={0} inputMode="decimal" value={p.perUserRupees || ''} onChange={(e) => set('perUserRupees', num(e.target.value))} /></Field>}
          {p.model !== 'quote' && <Field label="One-time setup fee (₹)" hint="Shown on the website; invoiced separately."><Input type="number" min={0} inputMode="decimal" value={p.setupFeeRupees || ''} onChange={(e) => set('setupFeeRupees', num(e.target.value))} /></Field>}
        </div>
        {p.model !== 'quote' && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Annual price"><Select value={p.annualMode} onChange={(e) => set('annualMode', e.target.value as PriceInput['annualMode'])}>{ANNUAL_MODES.map((m) => <option key={m} value={m}>{ANNUAL_LABEL[m]}</option>)}</Select></Field>
            {p.annualMode !== 'none' && (
              <Field label={p.annualMode === 'explicit' ? 'Annual price (₹)' : p.annualMode === 'percent_off' ? 'Discount (%)' : 'Months free'}>
                <Input type="number" min={0} inputMode="decimal" value={p.annualValue || ''} onChange={(e) => set('annualValue', num(e.target.value))} />
              </Field>
            )}
            <label className="flex items-center gap-2 self-end pb-2 text-[13px]"><input type="checkbox" className="size-4" checked={p.monthlyOffered} onChange={(e) => set('monthlyOffered', e.target.checked)} /> Offer monthly billing</label>
            {p.setupFeeRupees > 0 && p.annualMode !== 'none' && <label className="flex items-center gap-2 self-end pb-2 text-[13px]"><input type="checkbox" className="size-4" checked={Boolean(p.setupWaivedAnnual)} onChange={(e) => set('setupWaivedAnnual', e.target.checked)} /> Waive the setup fee on annual billing</label>}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Max projects" hint="Blank = unlimited"><Input type="number" min={0} value={limits.maxProjects} onChange={(e) => setLimits({ ...limits, maxProjects: e.target.value })} /></Field>
          <Field label="Max units" hint="Blank = unlimited"><Input type="number" min={0} value={limits.maxUnits} onChange={(e) => setLimits({ ...limits, maxUnits: e.target.value })} /></Field>
          <Field label="Max leads" hint="Blank = unlimited"><Input type="number" min={0} value={limits.maxLeads} onChange={(e) => setLimits({ ...limits, maxLeads: e.target.value })} /></Field>
          <Field label="Trial days" hint="Blank = no trial on this plan"><Input type="number" min={1} max={90} value={limits.trialDays} onChange={(e) => setLimits({ ...limits, trialDays: e.target.value })} /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="In-app plan features (one per line)"><Textarea rows={3} value={limits.features} onChange={(e) => setLimits({ ...limits, features: e.target.value })} /></Field>
          <Field label="Why this change? (audit log)"><Textarea rows={3} maxLength={200} value={limits.changeNote} onChange={(e) => setLimits({ ...limits, changeNote: e.target.value })} /></Field>
        </div>
      </fieldset>

      {result.ok ? <Preview price={result.price} /> : <Alert tone="warning">{result.error}</Alert>}
      {canEdit && <div className="flex justify-end"><Button onClick={() => void save()} loading={busy} disabled={!result.ok}>Save prices</Button></div>}
    </section>
  )
}

function Preview({ price }: { price: StoredPrice }) {
  if (price.pricing_model === 'quote') return <Alert tone="info">Shown as “Talk to us”. Not purchasable in the app.</Alert>
  const sizes = Array.from(new Set([1, price.included_seats, price.included_seats + 5, 25].filter((n) => n >= 1))).sort((a, b) => a - b)
  const saving = annualSaving(price)
  return (
    <div className="rounded-xl border border-default p-4">
      <p className="text-[13px] font-semibold">What a customer pays (before GST)</p>
      <table className="data-table mt-2 w-full text-[13px] tabular">
        <thead><tr className="text-left text-muted"><th className="py-1 font-medium">Users</th><th className="font-medium">Monthly</th><th className="font-medium">Annual{saving ? ` (save ${saving}%)` : ''}</th></tr></thead>
        <tbody>
          {sizes.map((n) => {
            const m = quote(price, n, 'monthly'), a = quote(price, n, 'annual')
            return <tr key={n} className="border-t border-default"><td className="py-1">{n}</td><td>{m === null ? '—' : rupees(m)}</td><td>{a === null ? '—' : rupees(a)}</td></tr>
          })}
        </tbody>
      </table>
      {price.pricing_model === 'fixed' && <p className="mt-2 text-[12px] text-muted">Fixed package: more than {price.included_seats} users is not offered.</p>}
      {price.setup_fee_cents > 0 && <p className="mt-2 text-[12px] text-muted">Plus a one-time setup fee of {rupees(price.setup_fee_cents)}{price.setup_fee_waived_annual ? ', waived on annual billing' : ''}.</p>}
    </div>
  )
}

export function PlanDisplayForm({ plan, canEdit }: { plan: CataloguePlan; canEdit: boolean }) {
  const [d, setD] = useState({
    name: plan.name, description: plan.description ?? '', isActive: plan.isActive, publicVisible: plan.publicVisible, displayOrder: plan.displayOrder,
    highlightLabel: plan.highlightLabel ?? '', audience: plan.audience ?? '', limitsLabel: plan.limitsLabel ?? '', ctaLabel: plan.ctaLabel ?? '',
    websiteFeatures: plan.websiteFeatures.length ? plan.websiteFeatures : [{ text: '' }] as PlanFeature[],
  })
  const { busy, run } = usePricingAction()
  const setF = (i: number, f: Partial<PlanFeature>) => setD((x) => ({ ...x, websiteFeatures: x.websiteFeatures.map((w, j) => (j === i ? { ...w, ...f } : w)) }))
  return (
    <section className={card} aria-labelledby="disp-h">
      <h2 id="disp-h" className="text-[15px] font-semibold">On the website</h2>
      <fieldset disabled={!canEdit} className="space-y-3">
        <div className="flex flex-wrap gap-5 text-[13px]">
          <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={d.publicVisible} onChange={(e) => setD({ ...d, publicVisible: e.target.checked })} /> Show on the pricing page</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={d.isActive} onChange={(e) => setD({ ...d, isActive: e.target.checked })} /> Can be bought (active)</label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Name"><Input value={d.name} maxLength={60} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
          <Field label="Order on the page" hint="Lower comes first"><Input type="number" min={0} max={1000} value={d.displayOrder} onChange={(e) => setD({ ...d, displayOrder: Math.round(num(e.target.value)) })} /></Field>
          <Field label="Badge" hint="e.g. Recommended — leave blank for none"><Input value={d.highlightLabel} maxLength={30} onChange={(e) => setD({ ...d, highlightLabel: e.target.value })} /></Field>
          <Field label="Who it is for"><Input value={d.audience} maxLength={120} onChange={(e) => setD({ ...d, audience: e.target.value })} /></Field>
          <Field label="Size line" hint="e.g. 2 projects · 15 seats"><Input value={d.limitsLabel} maxLength={60} onChange={(e) => setD({ ...d, limitsLabel: e.target.value })} /></Field>
          <Field label="Button text"><Input value={d.ctaLabel} maxLength={30} onChange={(e) => setD({ ...d, ctaLabel: e.target.value })} /></Field>
        </div>
        <Field label="Description"><Textarea rows={2} value={d.description} maxLength={300} onChange={(e) => setD({ ...d, description: e.target.value })} /></Field>
        <div className="space-y-2">
          <p className="text-[13px] font-medium">Features listed on the website</p>
          {d.websiteFeatures.map((f, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input aria-label={`Feature ${i + 1}`} value={f.text} maxLength={160} onChange={(e) => setF(i, { text: e.target.value })} />
              <label className="flex shrink-0 items-center gap-1 text-[12px] text-muted"><input type="checkbox" checked={Boolean(f.soon)} onChange={(e) => setF(i, { soon: e.target.checked })} /> Coming soon</label>
              <Button size="sm" variant="ghost" aria-label={`Remove feature ${i + 1}`} onClick={() => setD((x) => ({ ...x, websiteFeatures: x.websiteFeatures.filter((_, j) => j !== i) }))}><Trash2 aria-hidden /></Button>
            </div>
          ))}
          <Button size="sm" variant="secondary" onClick={() => setD((x) => ({ ...x, websiteFeatures: [...x.websiteFeatures, { text: '' }] }))}><Plus aria-hidden /> Add feature</Button>
          <p className="text-[12px] text-muted">List only what customers can use today; mark anything scheduled as Coming soon.</p>
        </div>
      </fieldset>
      {canEdit && <div className="flex justify-end"><Button onClick={() => void run({ action: 'updatePlan', code: plan.code, ...d }, 'Website details saved.')} loading={busy} disabled={d.name.trim().length < 2}>Save website details</Button></div>}
    </section>
  )
}
