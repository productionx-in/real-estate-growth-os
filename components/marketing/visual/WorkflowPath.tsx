'use client'
// components/marketing/visual/WorkflowPath.tsx — a workflow as a path: numbered icon nodes on a rail that draws in as it
// scrolls into view, one lit step you can pick (or play through), and every step's text kept on the page. Autoplay is
// opt-in (a button), stops on any pick, and never runs for visitors who prefer reduced motion.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Pause, Play } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { iconFor } from './icons'
import { useReveal } from './useReveal'

export function WorkflowPath({ steps }: { steps: { title: string; body: string }[] }) {
  const [active, setActive] = useState(0)
  const [playing, setPlaying] = useState(false)
  const canPlay = useSyncExternalStore(() => () => {}, () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches, () => false)
  const [revealRef, revealClass] = useReveal<HTMLDivElement>()
  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => setActive((a) => (a + 1) % steps.length), 2200)
    return () => clearInterval(t)
  }, [playing, steps.length])
  const pct = steps.length > 1 ? (active / (steps.length - 1)) * 100 : 100

  return (
    <div ref={revealRef} className={cn('mt-10', revealClass)}>
      <div className="flex items-center gap-3">
        <div aria-hidden className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--border)]">
          <div className="mk-rail h-full rounded-full bg-[var(--brand)] transition-[width] duration-500" style={{ width: `${pct}%` }} />
        </div>
        <span className="text-[12px] font-mono tabular-nums text-subtle" aria-live="polite">Step {active + 1} of {steps.length}</span>
        {canPlay && (
          <button type="button" onClick={() => setPlaying((p) => !p)} aria-pressed={playing}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--border)] bg-surface px-3 text-[12px] font-medium text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
            {playing ? <Pause aria-hidden className="size-3.5" /> : <Play aria-hidden className="size-3.5" />}{playing ? 'Pause' : 'Play the week'}
          </button>
        )}
      </div>
      <ol className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((s, i) => {
          const on = i === active, done = i < active, Icon = iconFor(`${s.title} ${s.body}`)
          return (
            <li key={s.title}>
              <button type="button" onClick={() => { setPlaying(false); setActive(i) }} aria-current={on ? 'step' : undefined}
                className={cn('group relative h-full w-full rounded-2xl border bg-surface p-5 text-left transition-all duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                  on ? 'border-[var(--brand)] shadow-lg -translate-y-0.5' : 'border-[var(--border)] hover:-translate-y-0.5 hover:shadow-md')}>
                <span className="flex items-center justify-between">
                  <span className={cn('relative flex size-11 items-center justify-center rounded-xl transition-colors duration-300', on ? 'bg-[var(--brand)] text-inverse' : done ? 'bg-brand-light text-brand' : 'bg-surface-hover text-muted')}>
                    {on && <span aria-hidden className="mk-ping absolute inset-0 rounded-xl bg-[var(--brand)] opacity-30" />}
                    <Icon aria-hidden className="relative size-5" />
                  </span>
                  <span className={cn('text-[12px] font-mono tabular-nums', on ? 'text-brand' : 'text-subtle')}>0{i + 1}</span>
                </span>
                <span className="mt-3 block text-[17px] font-semibold">{s.title}</span>
                <span className="mt-1.5 block text-[14px] leading-relaxed text-muted">{s.body}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
