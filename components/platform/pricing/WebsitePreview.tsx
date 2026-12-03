'use client'
// components/platform/pricing/WebsitePreview.tsx — Console → Pricing → Website preview: the real /pricing plan cards
// (components/marketing/PricingPlans.tsx), as visitors see them now, or as they would look with prices switched on.
import { useState } from 'react'
import { Alert } from '@/components/ui'
import { Segmented } from '@/components/ui/switch'
import { PricingPlans } from '@/components/marketing/PricingPlans'
import type { PricingView } from '@/lib/marketing/pricing-view'

export function WebsitePreview({ live, withPrices }: { live: PricingView; withPrices: PricingView }) {
  const [mode, setMode] = useState<'live' | 'prices'>('live')
  const view = mode === 'live' ? live : withPrices
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Preview" value={mode} onChange={setMode}
          options={[{ value: 'live', label: 'As visitors see it now' }, { value: 'prices', label: 'With public prices on' }]} />
        <p className="text-[12px] text-muted">Shows plans that are active and switched on for the website, in website order.</p>
      </div>
      {mode === 'prices' && !live.published && <Alert tone="info">Preview only. Prices are still hidden on the website until you switch “Public prices on website” on.</Alert>}
      {view.plans.length === 0 ? <p className="text-[13px] text-muted">No plans are shown on the website yet.</p> : (
        <div className="rounded-2xl border border-default bg-background p-4 sm:p-6"><PricingPlans view={view} /></div>
      )}
    </div>
  )
}
