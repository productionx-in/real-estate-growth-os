'use client'
// components/platform/pricing/PricingForms.tsx — the website price switch and the "New plan" form (Console → Pricing).
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import { Alert, Button, Field, Input, Select, Textarea } from '@/components/ui'
import type { PricingSettings } from '@/lib/dal/pricing-catalogue'
import { usePricingAction } from './usePost'

export function PricingSettingsForm({ initial, canEdit }: { initial: PricingSettings; canEdit: boolean }) {
  const [s, setS] = useState(initial)
  const { busy, run } = usePricingAction()
  const changed = JSON.stringify(s) !== JSON.stringify(initial)
  return (
    <section className="surface-raised space-y-3 rounded-2xl border border-default bg-surface p-5" aria-labelledby="site-h">
      <h2 id="site-h" className="text-[15px] font-semibold">Website</h2>
      <label className="flex items-start gap-3 text-[14px]">
        <input type="checkbox" className="mt-1 size-4" checked={s.pricesPublished} disabled={!canEdit} onChange={(e) => setS({ ...s, pricesPublished: e.target.checked })} />
        <span><span className="font-medium">Show amounts on the website</span><span className="block text-[13px] text-muted">Off: every plan says “Talk to us”. On: plans with a price show it; “Talk to us” plans stay as they are.</span></span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Billing shown first"><Select value={s.defaultCycle} disabled={!canEdit} onChange={(e) => setS({ ...s, defaultCycle: e.target.value as PricingSettings['defaultCycle'] })}><option value="annual">Annual</option><option value="monthly">Monthly</option></Select></Field>
        <Field label="Note under the prices" hint="e.g. Prices exclude GST."><Input value={s.footnote ?? ''} maxLength={300} disabled={!canEdit} onChange={(e) => setS({ ...s, footnote: e.target.value })} /></Field>
      </div>
      {canEdit && <Button onClick={() => void run({ action: 'settings', ...s }, 'Website pricing saved.')} loading={busy} disabled={!changed}>Save</Button>}
    </section>
  )
}

export function NewPlanForm() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ code: '', name: '', orgType: 'developer', tier: 'growth', audience: '', description: '' })
  const { busy, run } = usePricingAction()
  if (!open) return <Button size="sm" onClick={() => setOpen(true)}><Plus aria-hidden /> New plan</Button>
  async function save() {
    const ok = await run({ action: 'createPlan', code: f.code, name: f.name, orgType: f.orgType, tier: f.tier, description: f.description, audience: f.audience,
      isActive: true, publicVisible: false, displayOrder: 100, highlightLabel: null, limitsLabel: null, ctaLabel: 'Talk to us', websiteFeatures: [] }, 'Plan created. Set its prices next.')
    if (ok) router.push(`/platform/pricing/${f.code.trim().toLowerCase()}`)
  }
  return (
    <div className="surface-raised w-full space-y-3 rounded-2xl border border-default bg-surface p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" required><Input value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Growth" /></Field>
        <Field label="Code" required hint="Lower-case, used in links and billing (cannot change later)."><Input value={f.code} maxLength={40} onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} placeholder="growth_2027" /></Field>
        <Field label="For"><Select value={f.orgType} onChange={(e) => setF({ ...f, orgType: e.target.value })}><option value="developer">Developers</option><option value="channel_partner">Channel-partner agencies</option></Select></Field>
        <Field label="Tier (for entitlements)"><Select value={f.tier} onChange={(e) => setF({ ...f, tier: e.target.value })}><option value="starter">Starter</option><option value="growth">Growth</option><option value="enterprise">Enterprise</option><option value="custom">Custom</option></Select></Field>
        <Field label="Who it is for (website)"><Input value={f.audience} maxLength={120} onChange={(e) => setF({ ...f, audience: e.target.value })} /></Field>
        <Field label="Description"><Textarea rows={1} value={f.description} maxLength={300} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </div>
      <Alert tone="info">A new plan starts as “Talk to us” and hidden from the website. Set its prices and switch it on when it is ready.</Alert>
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={() => void save()} loading={busy} disabled={f.name.trim().length < 2 || f.code.length < 2}>Create plan</Button></div>
    </div>
  )
}
