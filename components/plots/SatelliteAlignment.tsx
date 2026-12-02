'use client'
// components/plots/SatelliteAlignment.tsx — owners, admins and managers pin the plot layout onto the satellite map:
// drag the three corner pins (top-left, top-right, bottom-left of the drawing) until plots sit on the real ground,
// then save. Buyers then see the layout over satellite imagery on the shared map.
import { useState } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { Satellite } from 'lucide-react'
import { Button } from '@/components/ui'
import { defaultCorners, type GeoCorners } from '@/lib/plots/geo'
import type { LayoutShape } from '@/lib/plots/svg'

const SatelliteOverlay = dynamic(() => import('@/components/plots/SatelliteOverlay').then((m) => m.SatelliteOverlay), { ssr: false, loading: () => <div className="h-[420px] animate-pulse rounded-xl bg-surface-sunken" /> })

export function SatelliteAlignment({ orgId, layoutId, viewBox, shapes, plots, saved, site }: {
  orgId: string; layoutId: string; viewBox: string; shapes: LayoutShape[]; plots: Record<string, { status: string }>
  saved: GeoCorners | null; site: { lat: number; lng: number } | null
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [corners, setCorners] = useState<GeoCorners | null>(saved ?? (site ? defaultCorners([site.lat, site.lng], viewBox) : null))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  async function save(value: GeoCorners | null) {
    setBusy(true); setMsg(null)
    const res = await fetch(`/api/plot-layouts/${layoutId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, geoCorners: value }) })
    const out = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return setMsg(out.error ?? 'Could not save.')
    setMsg(value ? 'Saved. Buyers now see the layout on the satellite map.' : 'Removed from the satellite map.')
    router.refresh()
  }

  return (
    <section aria-label="Satellite view" className="surface-raised space-y-3 rounded-2xl border border-default bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-[15px] font-semibold"><Satellite className="size-4 text-brand" aria-hidden /> Satellite view</h2>
          <p className="text-[13px] text-muted">{saved ? 'This layout is pinned to the ground. Buyers see it over satellite imagery.' : 'Pin this layout onto the satellite map so buyers see exactly where each plot is.'}</p>
        </div>
        {!open && <Button size="sm" variant="secondary" onClick={() => setOpen(true)} disabled={!corners}>{saved ? 'Adjust' : 'Pin on satellite map'}</Button>}
      </div>
      {!corners && <p className="text-[12px] text-muted">Set the project’s location first (Projects → Edit → Location), then come back here.</p>}
      {open && corners && (
        <>
          <p className="text-[12px] text-muted">Drag the three pins — <strong>TL</strong> top-left, <strong>TR</strong> top-right, <strong>BL</strong> bottom-left of the drawing — until the plots sit on the real ground. Zoom in for accuracy.</p>
          <SatelliteOverlay viewBox={viewBox} shapes={shapes} plots={plots} corners={corners} editable onChange={setCorners} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" loading={busy} onClick={() => void save(corners)}>Save placement</Button>
            {saved && <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm('Remove this layout from the satellite map?')) void save(null) }}>Remove</Button>}
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Close</Button>
          </div>
        </>
      )}
      {msg && <p className="text-[12px] text-muted" role="status">{msg}</p>}
    </section>
  )
}
