'use client'
// components/platform/MeasurePanel.tsx — Console Studio: the map's scale and each plot's size (Rio universal P2, 20260145).
//   Scale: staff click the two ends of one line whose real length they know (a road edge printed 40', a plot side printed
//   30') and type the length; or Rio's scale from the printed dimensions is used. With a scale every outline's area is
//   measured and shown next to the printed one. Agreement with the workspace's inventory sheet is shown as counts only:
//   staff never see unit details (the workspace sees each row on its own map page).
import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Ruler, Trash2 } from 'lucide-react'
import { Alert, Badge, Button, Card, Field, Input, Select } from '@/components/ui'
import { toast } from '@/components/ui/toast'
import { FACING_NAME, toUnit, type Facing, type MapScale } from '@/lib/plots/measure'
import type { StudioMeasurements } from '@/lib/plots/studio-server'

type P = [number, number]
const fmt = (n: number | null) => (n === null ? '—' : n.toLocaleString('en-IN', { maximumFractionDigits: 1 }))

export function MeasurePanel({ orgId, versionId, editable, imageUrl, page }: {
  orgId: string; versionId: string; editable: boolean; imageUrl: string; page: { width: number; height: number }
}) {
  const base = `/api/admin/plot-maps/versions/${versionId}/studio`
  const [data, setData] = useState<StudioMeasurements | null>(null)
  const [busy, setBusy] = useState<'load' | 'save' | null>('load')
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [pts, setPts] = useState<P[]>([])
  const [length, setLength] = useState('')
  const [unit, setUnit] = useState<'ft' | 'm'>('ft')
  const ref = useRef<HTMLDivElement>(null)

  /** Fetch the measurements; state is only set after the answer arrives. */
  const load = useCallback(async () => {
    try {
      const res = await fetch(`${base}?orgId=${orgId}&view=measure`, { cache: 'no-store' })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) setError(out.error ?? 'Could not load the measurements.')
      else { setData(out.measure); setError(null) }
    } catch { setError('Network error. Please try again.') }
  }, [base, orgId])
  useEffect(() => {
    let alive = true
    fetch(`${base}?orgId=${orgId}&view=measure`, { cache: 'no-store' })
      .then(async (res) => { const out = await res.json().catch(() => ({})); if (!alive) return; if (res.ok) setData(out.measure); else setError(out.error ?? 'Could not load the measurements.') })
      .catch(() => { if (alive) setError('Network error. Please try again.') })
      .finally(() => { if (alive) setBusy(null) })
    return () => { alive = false }
  }, [base, orgId])

  async function save(edge: { a: P; b: P; length: number; unit: 'ft' | 'm' } | null) {
    setBusy('save'); setError(null)
    try {
      const res = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, action: 'scale', edge }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not save the scale.'); return }
      toast.success(edge ? 'Scale set. Areas are measured from it now.' : 'Scale cleared.')
      setPicking(false); setPts([]); setLength('')
      await load()
    } catch { setError('Network error. Please try again.') } finally { setBusy(null) }
  }

  const click = (e: React.MouseEvent) => {
    const r = ref.current!.getBoundingClientRect()
    const p: P = [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]
    setPts((cur) => (cur.length >= 2 ? [p] : [...cur, p]))
  }
  const px = pts.length === 2 ? Math.hypot((pts[0][0] - pts[1][0]) * page.width, (pts[0][1] - pts[1][1]) * page.height) : 0
  const scale: MapScale | null = data?.scale ?? null
  const ref2 = scale?.ref
  const off = data?.plots.filter((p) => p.off).length ?? 0

  return (
    <Card className="space-y-3 p-4" aria-label="Scale and measurements">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold"><Ruler aria-hidden className="size-4 text-brand" /> Scale &amp; measurements</h2>
        {busy === 'load' && <Loader2 className="size-4 animate-spin text-muted" aria-label="Loading" />}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}

      <div className="flex flex-wrap items-center gap-2 text-[13px]" role="status">
        {scale ? (
          <>
            <Badge tone="success">Scale set</Badge>
            <span>1 px = {scale.ftPerPx.toFixed(4)} ft · {scale.source === 'edge' ? `from a ${fmt(ref2?.lengthFt ?? null)} ft line` : `from the printed dimensions of ${scale.samples} plots (within ${Math.round((scale.spread ?? 0) * 100)}%)`}</span>
          </>
        ) : <><Badge tone="neutral">No scale</Badge><span className="text-muted">Areas are not measured. Set one line of known length.</span></>}
        {data && <span className="text-muted">· {data.roads} road width{data.roads === 1 ? '' : 's'} read</span>}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={picking ? 'primary' : 'secondary'} onClick={() => { setPicking((v) => !v); setPts([]) }} disabled={!editable || !!busy}>
          <Ruler aria-hidden /> {picking ? 'Cancel' : scale ? 'Set the scale again' : 'Set the scale from a line'}
        </Button>
        {scale && <Button size="sm" variant="ghost" onClick={() => save(null)} disabled={!editable || !!busy}><Trash2 aria-hidden /> Clear scale</Button>}
      </div>
      {!editable && <p className="text-[12px] text-muted">Only a draft can be changed.</p>}

      {picking && (
        <div className="space-y-2">
          <p className="text-[12px] text-muted">Click the two ends of a line whose real length is printed or known (a road edge, a plot side). Zoom the page in your browser for precision.</p>
          <div ref={ref} onClick={click} className="relative inline-block max-w-full cursor-crosshair select-none overflow-hidden rounded-md border border-default">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl} alt="The layout: click the two ends of a line of known length" draggable={false} className="block max-h-[70vh] w-auto max-w-full" />
            <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              {pts.length === 2 && <line x1={pts[0][0] * 100} y1={pts[0][1] * 100} x2={pts[1][0] * 100} y2={pts[1][1] * 100} className="stroke-brand" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
              {pts.map((p, i) => <circle key={i} cx={p[0] * 100} cy={p[1] * 100} r={0.6} className="fill-brand" />)}
            </svg>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Real length" className="w-32"><Input type="number" inputMode="decimal" min={0} value={length} onChange={(e) => setLength(e.target.value)} disabled={pts.length < 2} /></Field>
            <Field label="Unit" className="w-28"><Select value={unit} onChange={(e) => setUnit(e.target.value as 'ft' | 'm')}><option value="ft">feet</option><option value="m">metres</option></Select></Field>
            <Button size="sm" disabled={pts.length < 2 || !(Number(length) > 0) || !!busy} onClick={() => save({ a: pts[0], b: pts[1], length: Number(length), unit })}>
              {busy === 'save' && <Loader2 className="animate-spin" aria-hidden />} Save scale
            </Button>
            <span className="text-[12px] text-muted">{pts.length < 2 ? `${pts.length} of 2 points` : `${Math.round(px)} px line`}</span>
          </div>
        </div>
      )}

      {data && (
        <>
          <p className="text-[13px]">
            Inventory sheet: <span className="font-medium">{data.sheet.ok}</span> agree · <span className={data.sheet.flagged ? 'font-medium text-warning' : 'font-medium'}>{data.sheet.flagged}</span> differ ·{' '}
            <span className="font-medium">{data.sheet.notInSheet}</span> not in the sheet · <span className="font-medium">{data.sheet.missingOnMap}</span> units not on the map.
            <span className="block text-[12px] text-muted">The workspace sees which plots and why on its map page. {off > 0 && `${off} outline${off === 1 ? '' : 's'} measure more than 7.5% off the printed area.`}</span>
          </p>
          {data.plots.length > 0 && (
            <div className="max-h-80 overflow-auto rounded-lg border border-default">
              <table className="data-table w-full text-left text-[12px]">
                <thead className="sticky top-0 bg-surface-muted text-muted">
                  <tr><th className="px-3 py-2 font-medium">Plot</th><th className="px-3 py-2 font-medium">Dimensions</th><th className="px-3 py-2 text-right font-medium">Printed (sq yd)</th><th className="px-3 py-2 text-right font-medium">Measured (sq yd)</th><th className="px-3 py-2 font-medium">Facing</th><th className="px-3 py-2 text-right font-medium">Road (ft)</th></tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {data.plots.map((p) => (
                    <tr key={p.label} className={p.off ? 'bg-warning-bg' : undefined}>
                      <td className="px-3 py-1.5 font-medium">{p.label}</td>
                      <td className="px-3 py-1.5">{p.dims ?? '—'}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums" title={p.areaText ?? undefined}>{fmt(p.areaSqft === null ? null : toUnit(p.areaSqft, 'sqyd'))}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{fmt(p.measuredSqft === null ? null : toUnit(p.measuredSqft, 'sqyd'))}{p.off && <span className="sr-only"> (differs from printed)</span>}</td>
                      <td className="px-3 py-1.5">{p.facing ? FACING_NAME[p.facing as Facing] : '—'}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{fmt(p.roadFt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Card>
  )
}
