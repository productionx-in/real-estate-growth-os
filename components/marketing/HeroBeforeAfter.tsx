'use client'
// components/marketing/HeroBeforeAfter.tsx — the hero closer: a Before / After switch. Before is a flat layout PDF (static, no
// script). After is the interactive RE masterplan with a live ₹ cost sheet, loaded as its own chunk: it is prefetched when the
// browser is idle and mounted only once the visitor asks for it, so the hero's first paint carries none of it.
import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils/cn'
import { FlatPdfSheet } from '@/components/marketing/visual/FlatPdfSheet'

const loadAfter = () => import('@/components/marketing/visual/HeroAfterMap')
const HeroAfterMap = dynamic(loadAfter, { ssr: false, loading: () => <div aria-busy="true" className="min-h-[360px] animate-pulse rounded-xl bg-[var(--surface-muted)]" /> })

export function HeroBeforeAfter() {
  const [view, setView] = useState<'before' | 'after'>('before')
  useEffect(() => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number }
    const t = w.requestIdleCallback ? w.requestIdleCallback(() => { void loadAfter() }) : window.setTimeout(() => { void loadAfter() }, 3000)
    return () => { if (!w.requestIdleCallback) window.clearTimeout(t) }
  }, [])
  return (
    <div className="ceramic rounded-3xl p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] font-semibold text-[var(--foreground)]">Same layout. Two ways to sell it.</p>
        <div role="group" aria-label="Before and after" className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
          {([['before', 'Before: flat layout PDF'], ['after', 'After: interactive map and cost sheet']] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} onPointerEnter={() => { void loadAfter() }}
              className={cn('min-h-11 rounded-full px-4 text-[13px] font-semibold transition-colors sm:min-h-9', view === k ? 'bg-[var(--brand)] text-white' : 'text-[var(--foreground-muted)] hover:text-[var(--foreground)]')}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4 min-h-[360px] lg:min-h-[340px]">{view === 'before' ? <FlatPdfSheet /> : <HeroAfterMap />}</div>
    </div>
  )
}
