'use client'
// components/marketing/PricingPlans.tsx — plan cards from Console → Pricing (lib/marketing/pricing-view.ts), with a
// monthly / annual switch and a team-size input when amounts are published. Developer plans as cards, agency plans
// in a strip below, then the trust commitments.
import { useState } from 'react'
import Link from 'next/link'
import { Check, Clock, Database, Download, Tag } from 'lucide-react'
import { TRUST_BADGES } from '@/lib/marketing/pricing'
import { annualMonthly, annualSaving, quote, rupees, type StoredPrice } from '@/lib/pricing/model'
import type { PlanView, PricingView } from '@/lib/marketing/pricing-view'

export function PriceBlock({ price, users, annual }: { price: StoredPrice | null; users: number; annual: boolean }) {
  if (!price) {
    return <><p className="text-[26px] font-extrabold tracking-tight">Talk to us</p><p className="text-[13px] text-[var(--foreground-muted)]">Hybrid base + project band, sized to your projects and team</p></>
  }
  const cycle = annual && price.annual_cents > 0 ? 'annual' : price.monthly_cents > 0 ? 'monthly' : 'annual'
  const total = quote(price, users, cycle)
  if (total === null) return <><p className="text-[22px] font-extrabold tracking-tight">Up to {price.included_seats} users</p><p className="text-[13px] text-[var(--foreground-muted)]">For a bigger team, talk to us about another plan.</p></>
  const perMonth = cycle === 'annual' ? Math.round(total / 12) : total
  const unit = price.pricing_model === 'per_user' ? `${rupees(price.seat_cents)} per user / month · minimum ${price.min_users ?? price.included_seats} users`
    : price.pricing_model === 'fixed' ? `Up to ${price.included_seats} users`
    : `${price.included_seats} users included · ${rupees(price.seat_cents)} / month per extra user`
  return (
    <>
      <p className="flex items-baseline gap-1"><span className="text-[34px] font-extrabold tracking-tight">{rupees(perMonth)}</span><span className="text-[14px] text-[var(--foreground-muted)]">/ month</span></p>
      <p className="text-[13px] text-[var(--foreground-muted)]">{cycle === 'annual' ? `${rupees(total)} billed yearly` : 'Billed monthly'} · {users} user{users === 1 ? '' : 's'}</p>
      <p className="text-[12px] text-[var(--foreground-subtle)] mt-0.5">{unit}{price.setup_fee_cents > 0 ? (cycle === 'annual' && price.setup_fee_waived_annual ? ' · no setup fee on annual billing' : ` · ${rupees(price.setup_fee_cents)} one-time setup${price.setup_fee_waived_annual ? ' (waived on annual)' : ''}`) : ''} · excludes GST</p>
    </>
  )
}

export function PlanCard({ plan, users, annual, offer }: { plan: PlanView; users: number; annual: boolean; offer: string | null }) {
  const highlight = Boolean(plan.highlight)
  return (
    <section aria-labelledby={`plan-${plan.code}`} className={`relative rounded-2xl bg-white p-7 ${highlight ? 'border-2 border-[var(--brand)] shadow-xl shadow-blue-900/10 xl:-mt-3' : 'border border-[var(--border)]'}`}>
      {highlight && <span className="absolute -top-3 left-7 px-3 py-0.5 text-[12px] font-semibold text-white bg-[var(--brand)] rounded-full">{plan.highlight}</span>}
      <h2 id={`plan-${plan.code}`} className="text-[18px] font-bold">{plan.name}</h2>
      {plan.limits && <p className="mt-1 text-[13px] font-semibold text-[var(--brand)]">{plan.limits}</p>}
      {plan.audience && <p className="mt-1 text-[14px] text-[var(--foreground-muted)] min-h-[42px]">{plan.audience}</p>}
      <div className="mt-5 min-h-[92px]"><PriceBlock price={plan.price} users={users} annual={annual} /></div>
      {offer && <p className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-success-bg px-2 py-1 text-[12px] font-semibold text-success"><Tag className="h-3.5 w-3.5" aria-hidden="true" />{offer}</p>}
      <Link href={`/demo?plan=${plan.code}`} className={`mt-6 block text-center px-4 py-3 text-[15px] font-semibold rounded-xl transition-colors ${highlight ? 'text-white bg-[var(--brand)] hover:bg-[var(--brand-hover)]' : 'text-[var(--foreground)] border border-[var(--border-strong)] hover:bg-[var(--surface-hover)]'}`}>{plan.cta}</Link>
      <ul className="mt-7 space-y-3">
        {plan.features.map((f) => (
          <li key={f.text} className="flex gap-2.5 text-[14px]">
            {f.soon ? <Clock className="w-4 h-4 mt-0.5 text-[var(--foreground-subtle)] flex-shrink-0" aria-hidden="true" /> : <Check className="w-4 h-4 mt-0.5 text-success flex-shrink-0" aria-hidden="true" />}
            <span className={f.soon ? 'text-[var(--foreground-muted)]' : ''}>{f.text}{f.soon && <span className="ml-1.5 text-[11px] font-semibold uppercase tracking-wide text-warning bg-warning-bg border border-warning/25 rounded px-1.5 py-px">Coming soon</span>}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function PricingPlans({ view }: { view: PricingView }) {
  const [annual, setAnnual] = useState(view.defaultCycle === 'annual')
  const [users, setUsers] = useState(10)
  const developer = view.plans.filter((p) => p.orgType === 'developer')
  const agencies = view.plans.filter((p) => p.orgType === 'channel_partner')
  const priced = view.plans.filter((p) => p.price)
  const bothCycles = priced.some((p) => p.price!.monthly_cents > 0) && priced.some((p) => p.price!.annual_cents > 0)
  const saving = Math.max(0, ...priced.map((p) => annualSaving(p.price!) ?? 0))
  // An offer shows only on a plan with a price, for the billing cycle being shown.
  const offerFor = (p: PlanView) => (p.price ? view.offers.find((o) => (!o.planCodes || o.planCodes.includes(p.code)) && o.cycles.includes(annual ? 'annual' : 'monthly'))?.label ?? null : null)

  return (
    <div>
      {priced.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          {bothCycles && (
            <div role="radiogroup" aria-label="Billing period" className="inline-flex p-1 rounded-xl bg-[var(--surface-hover)] border border-[var(--border)]">
              {[{ v: false, label: 'Monthly' }, { v: true, label: saving > 0 ? `Annual · save up to ${saving}%` : 'Annual' }].map((o) => (
                <button key={o.label} type="button" role="radio" aria-checked={annual === o.v} onClick={() => setAnnual(o.v)}
                  className={`px-4 py-2 text-[14px] font-semibold rounded-lg transition-colors ${annual === o.v ? 'bg-white shadow-sm text-[var(--foreground)]' : 'text-[var(--foreground-muted)] hover:text-[var(--foreground)]'}`}>{o.label}</button>
              ))}
            </div>
          )}
          <label className="inline-flex items-center gap-2 text-[14px] text-[var(--foreground-muted)]">
            Team size
            <input type="number" min={1} max={500} value={users} onChange={(e) => setUsers(Math.max(1, Math.min(500, Math.round(Number(e.target.value) || 1))))}
              className="w-20 px-3 py-2 rounded-lg border border-[var(--border-strong)] text-[var(--foreground)] font-semibold" />
            users
          </label>
        </div>
      )}

      <div className="mt-10 grid gap-6 sm:grid-cols-2 xl:grid-cols-4 items-start">
        {developer.map((p) => <PlanCard key={p.code} plan={p} users={users} annual={annual} offer={offerFor(p)} />)}
      </div>

      {agencies.map((a) => (
        <div key={a.code} className="mt-8 flex flex-col gap-3 rounded-2xl border border-dashed border-[var(--border-strong)] bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-[16px] font-bold">{a.name}</h2>
            <p className="mt-1 text-[14px] text-[var(--foreground-muted)]">{a.audience ? `${a.audience}: ` : ''}{a.features.filter((f) => !f.soon).map((f) => f.text.toLowerCase()).join(' · ')}.</p>
            {a.price && <p className="mt-1 text-[13px] font-semibold">{rupees(annual && a.price.annual_cents > 0 ? annualMonthly(a.price) : a.price.monthly_cents || annualMonthly(a.price))} / month · {a.price.pricing_model === 'per_user' ? `per user, minimum ${a.price.min_users}` : `${a.price.included_seats} users included`}</p>}
          </div>
          <Link href={`/demo?plan=${a.code}`} className="inline-flex shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] px-4 py-2.5 text-[14px] font-semibold hover:bg-[var(--surface-hover)]">{a.cta}</Link>
        </div>
      ))}

      {view.footnote && priced.length > 0 && <p className="mt-4 text-center text-[13px] text-[var(--foreground-muted)]">{view.footnote}</p>}

      <ul aria-label="Our commitments" className="mt-8 grid gap-4 md:grid-cols-2">
        {TRUST_BADGES.map((b) => {
          const Icon = /export/i.test(b.title) ? Download : /data/i.test(b.title) ? Database : Check
          return (
            <li key={b.title} className="flex gap-3 rounded-2xl border border-[var(--border)] bg-white p-5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-success-bg text-success"><Icon className="h-5 w-5" aria-hidden="true" /></span>
              <div><p className="text-[15px] font-semibold">{b.title}</p><p className="mt-1 text-[13px] leading-relaxed text-[var(--foreground-muted)]">{b.body}</p></div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
