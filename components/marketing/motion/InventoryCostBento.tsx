'use client'
// components/marketing/motion/InventoryCostBento.tsx — pick Apartments or Villa plots, tap a unit, and its sample cost
// sheet updates beside it. Statuses use the product's own colours (Open / Hold / Booked) with a text label, never colour
// alone. Sample figures only; local state, no data fetched. Animations are transform / opacity.
import { useState } from 'react'
import { cn } from '@/lib/utils/cn'

type St = 'open' | 'hold' | 'booked'
type Kind = 'apartments' | 'plots'
const SET: Record<Kind, { title: string; cells: { id: string; st: St; base: number; extra: [string, number][] }[]; unit: string }> = {
  apartments: {
    title: 'Tower B · floors 5–8', unit: 'Unit',
    cells: ['0501', '0502', '0503', '0504', '0601', '0602', '0603', '0604', '0701', '0702', '0703', '0704'].map((id, i) => ({
      id, st: (['open', 'booked', 'open', 'hold', 'booked', 'open', 'open', 'booked', 'hold', 'open', 'booked', 'open'] as St[])[i], base: 8_200_000 + (i % 4) * 150_000,
      extra: [['Floor rise', 20_000 * (Math.floor(i / 4) + 5)], ['PLC', i % 3 === 0 ? 150_000 : 0]],
    })),
  },
  plots: {
    title: 'Phase 2 · villa plots', unit: 'Plot',
    cells: ['P-14', 'P-15', 'P-16', 'P-17', 'P-21', 'P-22', 'P-23', 'P-24', 'P-31', 'P-32', 'P-33', 'P-34'].map((id, i) => ({
      id, st: (['booked', 'open', 'open', 'hold', 'open', 'booked', 'open', 'open', 'hold', 'booked', 'open', 'open'] as St[])[i], base: 5_400_000 + (i % 3) * 180_000,
      extra: [['Corner PLC', i % 4 === 0 ? 250_000 : 0], ['Road facing PLC', i % 2 === 0 ? 120_000 : 0]],
    })),
  },
}
const LABEL: Record<St, string> = { open: 'Open', hold: 'Hold', booked: 'Booked' }
const TONE: Record<St, string> = { open: 'bg-success-bg text-success border-success/30', hold: 'bg-warning-bg text-warning border-warning/30', booked: 'bg-danger-bg text-danger border-danger/30' }
const inr = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n)

export function InventoryCostBento() {
  const [kind, setKind] = useState<Kind>('apartments')
  const [pick, setPick] = useState<Record<Kind, string>>({ apartments: '0502', plots: 'P-15' })
  const s = SET[kind]
  const cell = s.cells.find((c) => c.id === pick[kind]) ?? s.cells[0]
  const total = cell.base + cell.extra.reduce((a, [, v]) => a + v, 0)
  return (
    <div className="ceramic grid gap-5 rounded-3xl p-5 md:grid-cols-[1.2fr_1fr]">
      <div>
        <div role="group" aria-label="Project type" className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
          {(['apartments', 'plots'] as Kind[]).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
              className={cn('min-h-9 rounded-full px-4 text-[13px] font-semibold transition-colors', kind === k ? 'bg-[var(--brand)] text-white' : 'text-[var(--foreground-muted)] hover:text-[var(--foreground)]')}>
              {k === 'apartments' ? 'Apartments' : 'Villa plots'}
            </button>
          ))}
        </div>
        <p className="mt-3 text-[12px] font-semibold text-[var(--foreground-muted)]">{s.title}</p>
        <ul className="mt-2 grid grid-cols-4 gap-2" aria-label={`${s.unit}s, tap one to see its cost sheet`}>
          {s.cells.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => setPick((p) => ({ ...p, [kind]: c.id }))} aria-pressed={cell.id === c.id} aria-label={`${s.unit} ${c.id}, ${LABEL[c.st]}`}
                className={cn('flex min-h-12 w-full flex-col items-center justify-center rounded-xl border text-[12px] font-semibold transition-transform duration-150 active:scale-95', TONE[c.st], cell.id === c.id && 'scale-105 ring-2 ring-[var(--brand)] shadow-md')}>
                {c.id}<span className="text-[10px] font-medium opacity-80">{LABEL[c.st]}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div key={`${kind}-${cell.id}`} aria-live="polite" className="mk-slide-in rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--brand)]">Cost sheet · {s.unit} {cell.id}</p>
        <dl className="mt-3 space-y-1.5 text-[13px]">
          <div className="flex justify-between"><dt className="text-[var(--foreground-muted)]">Base price</dt><dd className="tabular-nums">{inr(cell.base)}</dd></div>
          {cell.extra.map(([l, v]) => <div key={l} className="flex justify-between"><dt className="text-[var(--foreground-muted)]">{l}</dt><dd className="tabular-nums">{inr(v)}</dd></div>)}
          <div className="flex justify-between border-t border-[var(--border)] pt-2 text-[15px] font-bold"><dt>Total</dt><dd className="tabular-nums">{inr(total)}</dd></div>
        </dl>
        <p className="mt-3 text-[11px] text-[var(--foreground-subtle)]">Sample figures. Your cost sheet uses your own rates and charges.</p>
      </div>
    </div>
  )
}
