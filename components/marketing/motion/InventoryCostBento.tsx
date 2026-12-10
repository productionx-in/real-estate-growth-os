'use client'
// components/marketing/motion/InventoryCostBento.tsx — pick Apartments or Villa plots; each shows an architectural drawing
// (a floor plate, or a landscaped masterplan). Tap a flat or a plot and its sample cost sheet updates beside it. Statuses use
// the product's own colours plus a text label and a hatch on booked units, never colour alone. Sample figures only; local
// state, no data fetched. Animations are transform / opacity.
import { useState } from 'react'
import { cn } from '@/lib/utils/cn'
import { FloorplateSvg } from '@/components/marketing/visual/FloorplateSvg'
import { PlotMasterplanSvg } from '@/components/marketing/visual/PlotMasterplanSvg'
import { FLOORS, LABEL, PLOTS, flatSheet, flatsOn, plotSheet, type St } from '@/components/marketing/visual/inventory-data'

type Kind = 'apartments' | 'plots'
const inr = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n)
const SWATCH: Record<St, string> = { open: 'bg-success-bg border-success', hold: 'bg-warning-bg border-warning', booked: 'bg-danger-bg border-danger' }

export function InventoryCostBento() {
  const [kind, setKind] = useState<Kind>('apartments')
  const [floor, setFloor] = useState(5)
  const [flat, setFlat] = useState('0501')
  const [plot, setPlot] = useState('P-15')
  const flats = flatsOn(floor)
  const f = flats.find((x) => x.id === flat) ?? flats[0]
  const p = PLOTS.find((x) => x.id === plot) ?? PLOTS[0]
  const sheet = kind === 'apartments' ? flatSheet(f) : plotSheet(p)
  const id = kind === 'apartments' ? f.id : p.id
  const st = kind === 'apartments' ? f.st : p.st
  const total = sheet.base + sheet.extras.reduce((a, [, v]) => a + v, 0)
  const pickFloor = (n: number) => { setFloor(n); setFlat(`0${n}${f.id.slice(-2)}`) }
  return (
    <div className="ceramic grid gap-5 rounded-3xl p-5 lg:grid-cols-[1.55fr_1fr]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Project type" className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
            {(['apartments', 'plots'] as Kind[]).map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
                className={cn('min-h-9 rounded-full px-4 text-[13px] font-semibold transition-colors', kind === k ? 'bg-[var(--brand)] text-white' : 'text-[var(--foreground-muted)] hover:text-[var(--foreground)]')}>
                {k === 'apartments' ? 'Apartments' : 'Villa plots'}
              </button>
            ))}
          </div>
          {kind === 'apartments' && (
            <div role="group" aria-label="Floor" className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
              {FLOORS.map((n) => (
                <button key={n} type="button" aria-pressed={floor === n} onClick={() => pickFloor(n)}
                  className={cn('min-h-9 rounded-full px-3 text-[13px] font-semibold transition-colors', floor === n ? 'bg-[var(--brand-light)] text-[var(--brand)]' : 'text-[var(--foreground-muted)] hover:text-[var(--foreground)]')}>
                  Floor {n}
                </button>
              ))}
            </div>
          )}
        </div>
        <p className="mt-3 text-[12px] font-semibold text-[var(--foreground-muted)]">{kind === 'apartments' ? `Tower B · floor ${floor}` : 'Phase 2 · villa plots'}</p>
        <div className="mt-2 overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-2">
          <div className="min-w-[520px]">
            {kind === 'apartments'
              ? <FloorplateSvg flats={flats} selected={f.id} onPick={setFlat} floor={floor} />
              : <PlotMasterplanSvg selected={p.id} onPick={setPlot} />}
          </div>
        </div>
        <ul className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--foreground-muted)]" aria-label="Legend">
          {(['open', 'hold', 'booked'] as St[]).map((s) => (
            <li key={s} className="inline-flex items-center gap-1.5"><span aria-hidden="true" className={cn('size-3 rounded-sm border', SWATCH[s])} />{LABEL[s]}</li>
          ))}
          <li className="ml-auto">Illustration, not to scale. Tap a {kind === 'apartments' ? 'flat' : 'plot'}.</li>
        </ul>
      </div>
      <div key={`${kind}-${id}`} aria-live="polite" className="mk-slide-in h-fit rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--brand)]">Cost sheet · {kind === 'apartments' ? 'Flat' : 'Plot'} {id} · {LABEL[st]}</p>
        <dl className="mt-3 space-y-1.5 text-[13px]">
          {sheet.rows.map(([l, v]) => <div key={l} className="flex justify-between gap-3"><dt className="text-[var(--foreground-muted)]">{l}</dt><dd className="text-right">{v}</dd></div>)}
          <div className="flex justify-between border-t border-[var(--border)] pt-2"><dt className="text-[var(--foreground-muted)]">Base price</dt><dd className="tabular-nums">{inr(sheet.base)}</dd></div>
          {sheet.extras.map(([l, v]) => <div key={l} className="flex justify-between"><dt className="text-[var(--foreground-muted)]">{l}</dt><dd className="tabular-nums">{inr(v)}</dd></div>)}
          <div className="flex justify-between border-t border-[var(--border)] pt-2 text-[15px] font-bold"><dt>Total</dt><dd className="tabular-nums">{inr(total)}</dd></div>
        </dl>
        <p className="mt-3 text-[11px] text-[var(--foreground-subtle)]">Sample rates and figures. Your cost sheet uses your own rates and charges.</p>
      </div>
    </div>
  )
}
