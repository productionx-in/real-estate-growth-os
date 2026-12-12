'use client'
// components/marketing/visual/HeroAfterMap.tsx — the "After": the interactive masterplan with a live ₹ cost sheet. Pick a plot
// and the total recalculates (a corner plot pays its corner charge, a park-side plot its park charge). Sample figures; local state.
import { useState } from 'react'
import { PlotMasterplanSvg } from './PlotMasterplanSvg'
import { CostSheetCard } from './CostSheetCard'
import { PLOTS, plotSheet } from './inventory-data'

export default function HeroAfterMap() {
  const [id, setId] = useState('P-15')
  const p = PLOTS.find((x) => x.id === id) ?? PLOTS[0]
  return (
    <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
      <div className="min-w-0 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
        <div className="min-w-[420px]"><PlotMasterplanSvg selected={p.id} onPick={setId} /></div>
        <p className="mt-1 px-1 text-[11px] text-[var(--foreground-muted)]">Illustration, not to scale. Tap a plot.</p>
      </div>
      <CostSheetCard kind="Plot" id={p.id} st={p.st} sheet={plotSheet(p)} />
    </div>
  )
}
