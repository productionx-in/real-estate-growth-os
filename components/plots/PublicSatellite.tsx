'use client'
// components/plots/PublicSatellite.tsx — the buyer's satellite view on the shared map (only when the developer pinned
// the layout; lib/plots/geo.ts). Leaflet loads only in the browser.
import dynamic from 'next/dynamic'
import { Satellite } from 'lucide-react'
import type { GeoCorners } from '@/lib/plots/geo'
import type { LayoutShape } from '@/lib/plots/svg'

const SatelliteOverlay = dynamic(() => import('@/components/plots/SatelliteOverlay').then((m) => m.SatelliteOverlay), { ssr: false, loading: () => <div className="h-[420px] animate-pulse rounded-xl bg-surface-sunken" /> })

export function PublicSatellite(props: { viewBox: string; shapes: LayoutShape[]; plots: Record<string, { status: string }>; corners: GeoCorners }) {
  return (
    <section aria-label="Satellite view" className="surface-raised space-y-2 rounded-2xl border border-default bg-surface p-3 sm:p-4">
      <p className="flex items-center gap-2 px-1 text-[14px] font-semibold"><Satellite className="size-4 text-brand" aria-hidden /> On the ground</p>
      <SatelliteOverlay {...props} />
      <p className="px-1 text-[11px] text-subtle">Plot positions are placed by the developer on satellite imagery and are indicative.</p>
    </section>
  )
}
