'use client'
// components/platform/pricing/PlansList.tsx — Console → Pricing → Plans. Plans on the website (active and shown), in
// website order, with up/down arrows (no order numbers to type) and a "Show on website" switch; everything else —
// hidden, not for sale, legacy — folded into "Hidden / legacy plans", where the switch brings a plan back. Codes
// appear only as a small caption. Saves through the existing updatePlan action.
import Link from 'next/link'
import { ArrowDown, ArrowUp, ChevronDown, Pencil } from 'lucide-react'
import { Badge, Button } from '@/components/ui'
import { Switch } from '@/components/ui/switch'
import { MODEL_LABEL, describePrice } from '@/lib/pricing/model'
import { displayDraft, reorderPlans, updatePlanBody } from '@/lib/pricing/studio'
import type { CataloguePlan } from '@/lib/dal/pricing-catalogue'
import { usePricingAction } from './usePost'

const order = (a: CataloguePlan, b: CataloguePlan) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name)

export function PlansList({ plans, canEdit }: { plans: CataloguePlan[]; canEdit: boolean }) {
  const { busy, run, runSteps } = usePricingAction()
  const active = plans.filter((p) => p.isActive && p.publicVisible).sort(order)
  const legacy = plans.filter((p) => !(p.isActive && p.publicVisible)).sort(order)
  const byCode = new Map(plans.map((p) => [p.code, p]))
  const save = (p: CataloguePlan, patch: Partial<ReturnType<typeof displayDraft>>) => updatePlanBody(p.code, { ...displayDraft(p), ...patch }, p.websiteFeatures)

  function move(code: string, dir: -1 | 1) {
    const changes = reorderPlans(active, code, dir)
    void runSteps(changes.map((c) => ({ body: save(byCode.get(c.code)!, { displayOrder: c.displayOrder }), label: byCode.get(c.code)!.name })), 'Website order saved.')
  }

  const row = (p: CataloguePlan, i: number, list: CataloguePlan[], movable: boolean) => (
    <li key={p.id} className="group flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:flex-nowrap">
      {movable && canEdit && (
        <div className="flex shrink-0 flex-col">
          <Button size="sm" variant="ghost" className="h-7 px-1.5" aria-label={`Move ${p.name} up`} disabled={busy || i === 0} onClick={() => move(p.code, -1)}><ArrowUp aria-hidden /></Button>
          <Button size="sm" variant="ghost" className="h-7 px-1.5" aria-label={`Move ${p.name} down`} disabled={busy || i === list.length - 1} onClick={() => move(p.code, 1)}><ArrowDown aria-hidden /></Button>
        </div>
      )}
      <div className="min-w-0 flex-1 basis-[calc(100%-3.5rem)] sm:basis-0">
        <p className="flex flex-wrap items-center gap-2">
          <Link href={`/platform/pricing/${p.code}`} className="text-[15px] font-semibold text-foreground hover:text-brand">{p.name}</Link>
          {p.highlightLabel && <Badge tone="info">{p.highlightLabel}</Badge>}
          <span className="text-[12px] text-muted">{p.orgType === 'developer' ? 'Developers' : 'Agencies'}</span>
        </p>
        <p className="mt-0.5 text-[13px] tabular-nums text-muted">
          {!p.current ? 'No price yet' : p.current.pricing_model === 'quote' ? 'Talk to us · no price shown' : <>{MODEL_LABEL[p.current.pricing_model].label} · {describePrice(p.current)}</>}
          {!movable && <span className="ml-2 text-subtle">· {!p.isActive ? 'not for sale' : 'hidden from website'}</span>}
          <span className="ml-2 font-mono text-[11px] text-subtle transition-opacity pointer-fine:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">{p.code} · v{p.current?.version ?? '—'}</span>
        </p>
      </div>
      <Switch size="sm" className={movable && canEdit ? 'ml-12 sm:ml-0' : ''} label="Show on website" checked={p.publicVisible} disabled={!canEdit || busy}
        onChange={(on) => void run(save(p, { publicVisible: on }), on ? `${p.name} is shown on the website.` : `${p.name} is hidden from the website.`)} />
      <Link href={`/platform/pricing/${p.code}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-brand hover:bg-brand-light">
        <Pencil aria-hidden className="size-3.5" /> {canEdit ? 'Edit' : 'View'}
      </Link>
    </li>
  )

  return (
    <div className="space-y-4">
      {active.length === 0 ? <p className="rounded-2xl border border-dashed border-default p-6 text-center text-[13px] text-muted">No plans are on the website yet. Switch one on below.</p> : (
        <ul aria-label="Plans on the website, in website order" className="surface-raised divide-y divide-default overflow-hidden rounded-2xl border border-default bg-surface">
          {active.map((p, i) => row(p, i, active, true))}
        </ul>
      )}
      {legacy.length > 0 && (
        <details className="group/legacy rounded-2xl border border-default bg-surface-muted">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 text-[13px] font-semibold text-muted [&::-webkit-details-marker]:hidden">
            <ChevronDown aria-hidden className="size-4 transition-transform group-open/legacy:rotate-180" />
            Hidden / legacy plans <span className="rounded-full bg-surface-hover px-1.5 text-[11px] tabular-nums">{legacy.length}</span>
            <span className="font-normal">· not on the website; customers on them keep them</span>
          </summary>
          <ul className="divide-y divide-default border-t border-default bg-surface">{legacy.map((p, i) => row(p, i, legacy, false))}</ul>
        </details>
      )}
    </div>
  )
}
