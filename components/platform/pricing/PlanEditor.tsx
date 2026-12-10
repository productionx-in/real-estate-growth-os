'use client'
// components/platform/pricing/PlanEditor.tsx — Console → Pricing → a plan, as a two-column "pricing studio".
//   Left:  1 Pricing & billing (model cards, ₹ inputs, monthly and annual side by side, setup fee and its annual waiver)
//          2 Limits & entitlements (blank = Unlimited)
//          3 Website card & features (show on website, active for purchase, card text, one feature checklist)
//   Right: the plan's real /pricing card, live as you type, and what a customer pays for a team size (with setup fee).
// One save bar appears when something changed. It sends only what is needed through the existing API: website
// details → updatePlan (no new version); prices, limits or in-app features → savePrices (a new version, so
// customers keep the price they bought). The change note goes into the audit log with the new version.
import { HintLine } from '@/components/ui'
import { useId, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { Alert, Badge, Button, Field, Input, Label, Select } from '@/components/ui'
import { Segmented, Switch } from '@/components/ui/switch'
import { PlanCard } from '@/components/marketing/PricingPlans'
import { ANNUAL_LABEL, ANNUAL_MODES, MODEL_LABEL, PRICING_MODELS, annualSaving, rupees, toInput, toStoredPrice, type PriceInput, type StoredPrice } from '@/lib/pricing/model'
import {
  FEATURE_TAG_LABEL, changedParts, costFor, displayDraft, mergeFeatures, moveItem, planView, saveLabel, splitFeatures, updatePlanBody,
  type FeatureTag, type LimitsDraft, type StudioDraft, type StudioFeature,
} from '@/lib/pricing/studio'
import type { CataloguePlan } from '@/lib/dal/pricing-catalogue'
import { cn } from '@/lib/utils/cn'
import { usePricingAction } from './usePost'

const card = 'surface-raised space-y-4 rounded-2xl border border-default bg-surface p-5'
const num = (v: string) => (v === '' ? 0 : Number(v))
const optNum = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.round(Number(v))))
const NEW_PRICE: PriceInput = { model: 'package', monthlyRupees: 0, perUserRupees: 0, users: 5, annualMode: 'explicit', annualValue: 0, monthlyOffered: true, setupFeeRupees: 0 }

function startDraft(plan: CataloguePlan): StudioDraft {
  const c = plan.current
  return {
    display: displayDraft(plan),
    price: c ? toInput(c) : NEW_PRICE,
    limits: { maxProjects: c?.maxProjects?.toString() ?? '', maxUnits: c?.maxUnits?.toString() ?? '', maxLeads: c?.maxLeads?.toString() ?? '', trialDays: c?.trialDays?.toString() ?? '' },
    features: mergeFeatures(c?.features ?? [], plan.websiteFeatures),
  }
}

/** A labelled input with something drawn inside it (₹ prefix, ∞ badge). Field can't be used: it gives its id to the wrapper. */
function Adorned({ label, hint, children }: { label: string; hint?: string; children: (id: string, describedBy?: string) => React.ReactNode }) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">{children(id, hint ? `${id}-hint` : undefined)}</div>
      {hint && <p id={`${id}-hint`} className="text-[12px] text-subtle">{hint}</p>}
    </div>
  )
}

/** A number input with a ₹ prefix. */
function Rupee({ label, value, onChange, hint }: { label: string; value: number; onChange: (n: number) => void; hint?: string }) {
  return (
    <Adorned label={label} hint={hint}>
      {(id, describedBy) => <>
        <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[13px] text-muted">₹</span>
        <Input id={id} aria-describedby={describedBy} type="number" min={0} inputMode="decimal" className="pl-7 tabular-nums" value={value || ''} placeholder="0" onChange={(e) => onChange(num(e.target.value))} />
      </>}
    </Adorned>
  )
}

/** A limit; blank means unlimited. */
function Limit({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Adorned label={label}>
      {(id) => <>
        <Input id={id} type="number" min={0} inputMode="numeric" className="tabular-nums" value={value} placeholder="Unlimited" onChange={(e) => onChange(e.target.value)} />
        {value.trim() === '' && <Badge tone="neutral" className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">∞</Badge>}
      </>}
    </Adorned>
  )
}

export function PlanStudio({ plan, pricesPublished, canEdit }: { plan: CataloguePlan; pricesPublished: boolean; canEdit: boolean }) {
  const [base, setBase] = useState<StudioDraft>(() => startDraft(plan))
  const [d, setD] = useState<StudioDraft>(base)
  const [note, setNote] = useState('')
  const [seats, setSeats] = useState<string>(String(Math.max(1, d.price.users)))
  const [cycle, setCycle] = useState<'annual' | 'monthly'>('annual')
  const [previewPrices, setPreviewPrices] = useState(pricesPublished)
  const { busy, runSteps } = usePricingAction()

  const result = useMemo(() => toStoredPrice(d.price), [d.price])
  const parts = changedParts(base, d)
  const dirty = parts.display || parts.prices
  const nextVersion = (plan.current?.version ?? 0) + 1
  const setPrice = <K extends keyof PriceInput>(k: K, v: PriceInput[K]) => setD((x) => ({ ...x, price: { ...x.price, [k]: v } }))
  const setDisplay = <K extends keyof StudioDraft['display']>(k: K, v: StudioDraft['display'][K]) => setD((x) => ({ ...x, display: { ...x.display, [k]: v } }))
  const setLimit = (k: keyof LimitsDraft, v: string) => setD((x) => ({ ...x, limits: { ...x.limits, [k]: v } }))
  const setFeatures = (f: (list: StudioFeature[]) => StudioFeature[]) => setD((x) => ({ ...x, features: f(x.features) }))

  const trial = d.limits.trialDays.trim()
  const trialOk = trial === '' || (Number(trial) >= 1 && Number(trial) <= 90)
  const problem = d.display.name.trim().length < 2 ? 'The plan needs a name.' : parts.prices && !result.ok ? result.error : !trialOk ? 'Trial days must be 1–90, or blank for no trial.' : null

  async function save() {
    const f = splitFeatures(d.features)
    const steps = []
    if (parts.prices) {
      steps.push({ label: `prices (v${nextVersion})`, body: { action: 'savePrices', code: plan.code, price: d.price, limits: {
        maxProjects: optNum(d.limits.maxProjects), maxUnits: optNum(d.limits.maxUnits), maxLeads: optNum(d.limits.maxLeads),
        trialDays: trial ? Math.round(Number(trial)) : null, features: f.inApp, changeNote: note.trim() || null,
      } } })
    }
    if (parts.display) steps.push({ label: 'website details', body: updatePlanBody(plan.code, d.display, f.website) })
    const ok = await runSteps(steps, parts.prices ? `Saved. v${nextVersion} is now the current price.` : 'Website details saved.')
    if (ok) { setBase(d); setNote('') }
  }

  // Right column: the card exactly as /pricing renders it, and a cost check.
  const stored: StoredPrice | null = result.ok ? result.price : null
  const f = splitFeatures(d.features)
  const preview = planView({
    code: plan.code, name: d.display.name || plan.name, orgType: plan.orgType, limitsLabel: d.display.limitsLabel || null, audience: d.display.audience || null,
    highlightLabel: d.display.highlightLabel || null, ctaLabel: d.display.ctaLabel || null, websiteFeatures: f.website, current: stored,
  }, previewPrices)
  const seatCount = Math.max(1, Math.round(Number(seats) || 1))
  const cost = stored ? costFor(stored, seatCount, cycle) : null
  const saving = stored ? annualSaving(stored) : null
  const seatOptions = Array.from(new Set(['5', '15', '25', String(Math.max(1, d.price.users))])).sort((a, b) => Number(a) - Number(b))

  return (
    <div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]">
        <fieldset disabled={!canEdit} className="min-w-0 space-y-5">
          {/* 1 · Pricing & billing */}
          <section className={card} aria-labelledby="s-price">
            <div>
              <h2 id="s-price" className="text-[15px] font-semibold text-foreground">1 · Pricing & billing</h2>
              <p className="text-[13px] text-muted">Rupees, before GST. {plan.current?.subscribers ? `${plan.current.subscribers} customer(s) on v${plan.current.version} keep their price when you save a new one.` : 'Nobody is on the current version yet.'}</p>
            </div>
            <div role="radiogroup" aria-label="Pricing model" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {PRICING_MODELS.map((m) => (
                <button key={m} type="button" role="radio" aria-checked={d.price.model === m} onClick={() => setPrice('model', m)}
                  className={cn('rounded-xl border p-3 text-left transition-colors duration-150', d.price.model === m ? 'border-brand bg-brand-light ring-1 ring-brand' : 'border-default hover:bg-surface-hover')}>
                  <span className="block text-[13px] font-semibold text-foreground">{MODEL_LABEL[m].label}</span>
                  <span className="mt-0.5 block text-[12px] text-muted">{MODEL_LABEL[m].help}</span>
                </button>
              ))}
            </div>
            {d.price.model !== 'quote' && (
              <>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-3 rounded-xl border border-default p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[13px] font-semibold">Monthly</p>
                      <Switch size="sm" label="Offered" checked={d.price.monthlyOffered} onChange={(v) => setPrice('monthlyOffered', v)} />
                    </div>
                    {(d.price.model === 'package' || d.price.model === 'fixed') && <Rupee label="Package price / month" value={d.price.monthlyRupees} onChange={(n) => setPrice('monthlyRupees', n)} />}
                    {d.price.model === 'package' && <Rupee label="Each extra user / month" value={d.price.perUserRupees} onChange={(n) => setPrice('perUserRupees', n)} />}
                    {d.price.model === 'per_user' && <Rupee label="Price per user / month" value={d.price.perUserRupees} onChange={(n) => setPrice('perUserRupees', n)} />}
                  </div>
                  <div className="space-y-3 rounded-xl border border-default p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[13px] font-semibold">Annual</p>
                      {saving ? <Badge tone="success">Saves {saving}%</Badge> : null}
                    </div>
                    <Field label="How the annual price is set"><Select value={d.price.annualMode} onChange={(e) => setPrice('annualMode', e.target.value as PriceInput['annualMode'])}>{ANNUAL_MODES.map((m) => <option key={m} value={m}>{ANNUAL_LABEL[m]}</option>)}</Select></Field>
                    {d.price.annualMode === 'explicit' && <Rupee label="Annual price" value={d.price.annualValue} onChange={(n) => setPrice('annualValue', n)} />}
                    {(d.price.annualMode === 'percent_off' || d.price.annualMode === 'months_free') && (
                      <Field label={d.price.annualMode === 'percent_off' ? 'Discount (%)' : 'Months free'}><Input type="number" min={0} inputMode="decimal" className="tabular-nums" value={d.price.annualValue || ''} onChange={(e) => setPrice('annualValue', num(e.target.value))} /></Field>
                    )}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Rupee label="One-time setup fee" hint="Shown on the website; invoiced separately." value={d.price.setupFeeRupees} onChange={(n) => setPrice('setupFeeRupees', n)} />
                  <div className="flex items-end pb-1">
                    <Switch label="Waive setup fee on annual" description={d.price.setupFeeRupees > 0 && d.price.annualMode !== 'none' ? 'Annual customers pay no setup fee.' : 'Needs a setup fee and annual billing.'}
                      checked={Boolean(d.price.setupWaivedAnnual) && d.price.setupFeeRupees > 0 && d.price.annualMode !== 'none'}
                      disabled={!canEdit || !(d.price.setupFeeRupees > 0 && d.price.annualMode !== 'none')} onChange={(v) => setPrice('setupWaivedAnnual', v)} />
                  </div>
                </div>
              </>
            )}
            {d.price.model === 'quote' && <Alert tone="info">Shown as “Talk to us”. Not purchasable in the app.</Alert>}
            {parts.prices && !result.ok && <Alert tone="warning">{result.error}</Alert>}
          </section>

          {/* 2 · Limits & entitlements */}
          <section className={card} aria-labelledby="s-limits">
            <div>
              <h2 id="s-limits" className="text-[15px] font-semibold text-foreground">2 · Limits & entitlements</h2>
              <p className="text-[13px] text-muted">Leave a box blank for unlimited.</p>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Field label={d.price.model === 'per_user' ? 'Minimum users' : d.price.model === 'fixed' ? 'Users allowed' : 'Users included'}>
                <Input type="number" min={1} inputMode="numeric" className="tabular-nums" value={d.price.users} onChange={(e) => setPrice('users', Math.round(num(e.target.value)))} />
              </Field>
              <Limit label="Max projects" value={d.limits.maxProjects} onChange={(v) => setLimit('maxProjects', v)} />
              <Limit label="Max units" value={d.limits.maxUnits} onChange={(v) => setLimit('maxUnits', v)} />
              <Limit label="Max leads" value={d.limits.maxLeads} onChange={(v) => setLimit('maxLeads', v)} />
            </div>
            <div className="max-w-[220px]">
              <Field label="Free trial (days)" hint="Blank = no trial on this plan"><Input type="number" min={1} max={90} className="tabular-nums" value={d.limits.trialDays} onChange={(e) => setLimit('trialDays', e.target.value)} /></Field>
            </div>
          </section>

          {/* 3 · Website card & features */}
          <section className={card} aria-labelledby="s-site">
            <h2 id="s-site" className="text-[15px] font-semibold text-foreground">3 · Website card & features</h2>
            <div className="flex flex-wrap gap-x-8 gap-y-2">
              <Switch label="Show on website" checked={d.display.publicVisible} onChange={(v) => setDisplay('publicVisible', v)} disabled={!canEdit} />
              <Switch label="Active for purchase" description="Off moves it to Hidden / legacy plans." checked={d.display.isActive} onChange={(v) => setDisplay('isActive', v)} disabled={!canEdit} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Plan name"><Input value={d.display.name} maxLength={60} onChange={(e) => setDisplay('name', e.target.value)} /></Field>
              <Field label="Badge" hint="e.g. Recommended — blank for none"><Input value={d.display.highlightLabel} maxLength={30} onChange={(e) => setDisplay('highlightLabel', e.target.value)} /></Field>
              <Field label="Who it is for"><Input value={d.display.audience} maxLength={120} onChange={(e) => setDisplay('audience', e.target.value)} /></Field>
              <Field label="Size line" hint="e.g. 2 projects · 15 users"><Input value={d.display.limitsLabel} maxLength={60} onChange={(e) => setDisplay('limitsLabel', e.target.value)} /></Field>
              <Field label="Button text"><Input value={d.display.ctaLabel} maxLength={30} onChange={(e) => setDisplay('ctaLabel', e.target.value)} placeholder="Talk to us" /></Field>
              <Field label="Internal description"><Input value={d.display.description} maxLength={300} onChange={(e) => setDisplay('description', e.target.value)} /></Field>
            </div>
            <div className="space-y-2">
              <div>
                <p className="text-[13px] font-semibold">Feature checklist</p>
                <HintLine className="text-[12px] text-muted">One list. “App + website” is an in-app entitlement shown on the card; “Coming soon” shows on the card with a tag and is never an entitlement. List only what customers can use today as live.</HintLine>
              </div>
              <ul className="space-y-2">
                {d.features.map((ft, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-default p-2 sm:flex-nowrap">
                    <div className="flex shrink-0">
                      <Button size="sm" variant="ghost" className="h-8 px-1.5" aria-label={`Move feature ${i + 1} up`} disabled={i === 0} onClick={() => setFeatures((l) => moveItem(l, i, -1))}><ArrowUp aria-hidden /></Button>
                      <Button size="sm" variant="ghost" className="h-8 px-1.5" aria-label={`Move feature ${i + 1} down`} disabled={i === d.features.length - 1} onClick={() => setFeatures((l) => moveItem(l, i, 1))}><ArrowDown aria-hidden /></Button>
                    </div>
                    <Input aria-label={`Feature ${i + 1}`} className="min-w-0 flex-1" value={ft.text} maxLength={160} onChange={(e) => setFeatures((l) => l.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                    <Select aria-label={`Feature ${i + 1} shows where`} className="w-auto sm:w-40" value={ft.tag} onChange={(e) => setFeatures((l) => l.map((x, j) => (j === i ? { ...x, tag: e.target.value as FeatureTag } : x)))}>
                      {(Object.keys(FEATURE_TAG_LABEL) as FeatureTag[]).map((t) => <option key={t} value={t}>{FEATURE_TAG_LABEL[t]}</option>)}
                    </Select>
                    <Button size="sm" variant="ghost" aria-label={`Remove feature ${i + 1}`} onClick={() => setFeatures((l) => l.filter((_, j) => j !== i))}><Trash2 aria-hidden /></Button>
                  </li>
                ))}
              </ul>
              <Button size="sm" variant="secondary" disabled={d.features.length >= 20} onClick={() => setFeatures((l) => [...l, { text: '', tag: 'both' }])}><Plus aria-hidden /> Add feature</Button>
            </div>
          </section>
        </fieldset>

        {/* Right column: live preview */}
        <aside aria-label="Live preview" className="min-w-0 space-y-4 lg:sticky lg:top-4">
          <div className="space-y-3 rounded-2xl border border-default bg-surface-muted p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] font-semibold">Website card</p>
              <Segmented label="Card preview" value={previewPrices ? 'on' : 'off'} onChange={(v) => setPreviewPrices(v === 'on')}
                options={[{ value: 'off', label: 'Talk to us' }, { value: 'on', label: 'With price' }]} />
            </div>
            {!d.display.publicVisible && <p className="text-[12px] text-warning">Hidden from the website: visitors won’t see this card.</p>}
            <div className="pointer-events-none select-none" aria-hidden><PlanCard plan={preview} users={seatCount} annual={cycle === 'annual'} offer={null} /></div>
          </div>

          <div className="surface-raised space-y-3 rounded-2xl border border-default bg-surface p-4">
            <p className="text-[13px] font-semibold">What a customer pays</p>
            <div className="flex flex-wrap gap-2">
              <Segmented label="Team size" value={seats} onChange={setSeats} options={seatOptions.map((s) => ({ value: s, label: `${s} users` }))} />
              <Segmented label="Billing" value={cycle} onChange={setCycle} options={[{ value: 'annual', label: 'Annual' }, { value: 'monthly', label: 'Monthly' }]} />
            </div>
            {!stored ? <p className="text-[13px] text-muted">Complete the prices to see totals.</p>
              : stored.pricing_model === 'quote' ? <p className="text-[13px] text-muted">“Talk to us” — priced per customer.</p>
              : !cost ? <p className="text-[13px] text-muted">{cycle === 'annual' && stored.annual_cents <= 0 ? 'Annual billing is not offered.' : cycle === 'monthly' && stored.monthly_cents <= 0 ? 'Monthly billing is not offered.' : `Not offered for ${seatCount} users on a fixed package.`}</p>
              : (
                <dl className="space-y-1.5 text-[13px] tabular-nums">
                  <div className="flex justify-between gap-3"><dt className="text-muted">{cycle === 'annual' ? 'Annual subscription' : 'Monthly subscription'}</dt><dd>{rupees(cost.subtotal)}</dd></div>
                  {stored.setup_fee_cents > 0 && <div className="flex justify-between gap-3"><dt className="text-muted">One-time setup</dt><dd>{cost.setupWaived ? <span className="text-success">Waived</span> : rupees(cost.setup)}</dd></div>}
                  <div className="flex justify-between gap-3 border-t border-default pt-1.5 font-semibold"><dt>{cycle === 'annual' ? 'First-year total' : 'First month total'}</dt><dd>{rupees(cost.total)}</dd></div>
                  <p className="text-[12px] text-muted">Before discounts and 18% GST.{cycle === 'annual' ? ` ≈ ${rupees(Math.round(cost.subtotal / 12))} / month.` : ''}</p>
                </dl>
              )}
          </div>
        </aside>
      </div>

      {canEdit && dirty && (
        <div role="region" aria-label="Unsaved changes" className="sticky bottom-3 z-30 mt-5 rounded-2xl border border-default bg-surface/95 px-4 py-3 backdrop-blur [box-shadow:var(--shadow-lg)] mb-[env(safe-area-inset-bottom)]">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-[13px] font-medium text-foreground">
              Unsaved changes{parts.prices ? ` · creates price v${nextVersion}` : ' · website details only'}
            </p>
            {problem && <p className="text-[12px] text-warning">{problem}</p>}
            {parts.prices && <Input aria-label="Change note (for audit log)" className="min-w-[200px] flex-1" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Change note (for audit log) — optional" />}
            <div className="ml-auto flex gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => { setD(base); setNote('') }}>Discard</Button>
              <Button loading={busy} disabled={Boolean(problem)} onClick={() => void save()}>{saveLabel(parts, nextVersion)}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
