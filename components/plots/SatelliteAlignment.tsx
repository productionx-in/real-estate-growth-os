'use client'
// components/plots/SatelliteAlignment.tsx — the Satellite Alignment tool (owners and admins): pin the plot layout onto the
// satellite map by its four corners, set how strongly the plots show, then save. Buyers and the team then get a
// Masterplan | Satellite toggle on the map. Nothing here loads until the tool is opened (Leaflet included), and place search
// is free: the project's saved location, its saved landmarks, or coordinates typed in — no paid lookup.
import { useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { MapPin, Satellite } from 'lucide-react'
import { Button, Input, Select } from '@/components/ui'
import { cleanOpacity, cornerProblem, defaultSatelliteCorners, OPACITY_DEFAULT, parseCoordinates, PROBLEM_TEXT, recentre, unitToGps, type LatLng, type SatCorners } from '@/lib/plots/satellite'
import type { LayoutShape } from '@/lib/plots/svg'

const SatelliteOverlay = dynamic(() => import('@/components/plots/SatelliteOverlay').then((m) => m.SatelliteOverlay), { ssr: false, loading: () => <div className="h-[420px] animate-pulse rounded-xl bg-surface-sunken" aria-label="Loading the satellite map" /> })

export interface AlignPlace { id: string; name: string; lat: number; lng: number }

export function SatelliteAlignment({ orgId, layoutId, viewBox, shapes, plots, colors, saved, savedOpacity, site, landmarks = [], endpoint }: {
  orgId: string; layoutId: string; viewBox: string; shapes: LayoutShape[]; plots: Record<string, { status: string }>
  colors?: Record<string, string>
  saved: SatCorners | null; savedOpacity: number; site: LatLng | null; landmarks?: AlignPlace[]
  /** Where to PATCH (tests point it at a stub). */
  endpoint?: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const places = useMemo<AlignPlace[]>(() => [...(site ? [{ id: 'site', name: 'Project location', lat: site.lat, lng: site.lng }] : []), ...landmarks], [site, landmarks])
  const start = saved ?? (site ? defaultSatelliteCorners(site, viewBox) : null)
  const [corners, setCorners] = useState<SatCorners | null>(start)
  const [opacity, setOpacity] = useState(cleanOpacity(savedOpacity))
  const [coords, setCoords] = useState('')
  const [coordError, setCoordError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [fit, setFit] = useState(0)
  const problem = corners ? cornerProblem(corners) : 'missing'
  const dirty = JSON.stringify(corners) !== JSON.stringify(saved) || opacity !== cleanOpacity(savedOpacity)

  function goTo(p: LatLng) {
    setCoordError(null)
    setCorners((c) => (c ? recentre(c, p) : defaultSatelliteCorners(p, viewBox)))
    setFit((n) => n + 1)
  }
  function submitCoords() {
    const p = parseCoordinates(coords)
    if (!p) return setCoordError('Enter latitude and longitude, like 17.4401, 78.3489.')
    goTo(p); setCoords('')
  }
  async function save(body: Record<string, unknown>, done: string) {
    setBusy(true); setMsg(null)
    const res = await fetch(endpoint ?? `/api/plot-layouts/${layoutId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, ...body }) })
    const out = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return setMsg(out.error ?? 'Could not save.')
    setMsg(done); router.refresh()
  }
  const reset = () => { setCorners(start); setFit((n) => n + 1); setOpacity(cleanOpacity(savedOpacity)); setMsg(null); setCoordError(null) }
  const centre = corners && !problem ? unitToGps(corners, 0.5, 0.5) : null

  return (
    <section aria-label="Satellite alignment" className="surface-raised space-y-3 rounded-2xl border border-default bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-[15px] font-semibold"><Satellite className="size-4 text-brand" aria-hidden /> Satellite alignment</h2>
          <p className="text-[13px] text-muted">{saved ? 'This layout is pinned to the ground. Buyers and your team can switch the map to Satellite.' : 'Pin the layout by its four corners so buyers can see exactly where each plot is on the ground.'}</p>
        </div>
        {!open && <Button size="md" variant="secondary" onClick={() => setOpen(true)}>{saved ? 'Adjust alignment' : 'Align on satellite'}</Button>}
      </div>

      {open && (
        <>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <div className="space-y-1">
              <label htmlFor="sat-coords" className="text-[13px] font-medium">Go to coordinates</label>
              <div className="flex gap-2">
                <Input id="sat-coords" inputMode="decimal" autoComplete="off" placeholder="17.4401, 78.3489" value={coords} onChange={(e) => setCoords(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitCoords() } }} aria-invalid={!!coordError} aria-describedby={coordError ? 'sat-coords-err' : undefined} />
                <Button size="md" variant="secondary" onClick={submitCoords} disabled={!coords.trim()}>Go</Button>
              </div>
              {coordError && <p id="sat-coords-err" role="alert" className="text-[12px] text-danger">{coordError}</p>}
            </div>
            {places.length > 0 && (
              <div className="space-y-1">
                <label htmlFor="sat-place" className="text-[13px] font-medium">Or jump to a saved place</label>
                <Select id="sat-place" defaultValue="" onChange={(e) => { const p = places.find((x) => x.id === e.target.value); if (p) goTo(p); e.target.value = '' }}>
                  <option value="">Choose a place…</option>
                  {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </div>
            )}
          </div>

          {!corners ? (
            <p className="rounded-lg border border-dashed border-default p-4 text-[13px] text-muted">Set the project’s location first (Projects → Edit → Location), or enter coordinates above to place the layout.</p>
          ) : (
            <>
              <p className="text-[12px] text-muted">Drag the four pins — <strong>NW</strong> top-left, <strong>NE</strong> top-right, <strong>SE</strong> bottom-right, <strong>SW</strong> bottom-left of the drawing — until the plots sit on the real ground. With a pin focused, arrow keys nudge it 1 m (Shift: 10 m). Zoom in for accuracy.</p>
              <SatelliteOverlay viewBox={viewBox} shapes={shapes} plots={plots} colors={colors} corners={corners} opacity={opacity} editable onChange={setCorners} fitSignal={fit} />
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <label className="flex min-h-11 flex-1 items-center gap-3 text-[13px] font-medium sm:max-w-sm">
                  <span className="shrink-0">Plot opacity</span>
                  <input type="range" min={10} max={100} step={5} value={Math.round(opacity * 100)} onChange={(e) => setOpacity(cleanOpacity(Number(e.target.value) / 100))}
                    aria-label="Plot opacity" aria-valuetext={`${Math.round(opacity * 100)} percent`} className="h-11 w-full accent-[var(--brand)]" />
                  <span className="w-10 shrink-0 tabular-nums text-muted">{Math.round(opacity * 100)}%</span>
                </label>
                {opacity !== OPACITY_DEFAULT && <button type="button" onClick={() => setOpacity(OPACITY_DEFAULT)} className="min-h-11 text-[12px] text-muted underline">Use 85%</button>}
              </div>
              {problem && <p role="alert" className="text-[12px] text-danger">{PROBLEM_TEXT[problem]}</p>}
              {centre && <p className="flex items-center gap-1.5 text-[12px] text-subtle"><MapPin className="size-3.5" aria-hidden /> Centre {centre.lat.toFixed(5)}, {centre.lng.toFixed(5)}</p>}
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="md" loading={busy} disabled={!corners || !!problem || !dirty} onClick={() => void save({ satelliteCorners: corners, satelliteOpacity: opacity }, 'Saved. Buyers and your team can now switch the map to Satellite.')}>Save alignment</Button>
            <Button size="md" variant="secondary" disabled={busy || !dirty} onClick={reset}>Reset</Button>
            {saved && <Button size="md" variant="ghost" disabled={busy} onClick={() => { if (window.confirm('Remove this layout from the satellite map? The Satellite option disappears for everyone.')) void save({ satelliteCorners: null }, 'Removed from the satellite map.') }}>Remove</Button>}
            <Button size="md" variant="ghost" onClick={() => setOpen(false)}>Close</Button>
          </div>
        </>
      )}
      {msg && <p className="text-[12px] text-muted" role="status">{msg}</p>}
    </section>
  )
}
