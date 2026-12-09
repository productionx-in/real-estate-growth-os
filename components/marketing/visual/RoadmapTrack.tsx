'use client'
// components/marketing/visual/RoadmapTrack.tsx — the four-stage roadmap as an interactive track: a rail of stage nodes
// (tap or use the arrow keys), a progress bar of live / needs-your-account / planned items, and the open stage's items
// as icon rows. Every count is derived from lib/marketing/roadmap.ts, so statuses can never drift from the text.
import { useState } from 'react'
import { CheckCircle2, Clock, Plug } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { iconFor } from './icons'
import { useReveal } from './useReveal'

type Status = 'live' | 'needs_setup' | 'planned'
export interface TrackStage { n: number; name: string; when: string; summary: string; items: { text: string; status: Status }[] }

const PILL: Record<Status, { Icon: typeof Clock; cls: string; tile: string }> = {
  live: { Icon: CheckCircle2, cls: 'bg-success-bg text-success', tile: 'bg-success-bg text-success' },
  needs_setup: { Icon: Plug, cls: 'bg-info-bg text-info', tile: 'bg-info-bg text-info' },
  planned: { Icon: Clock, cls: 'bg-surface-hover text-muted', tile: 'bg-surface-hover text-muted' },
}
const count = (s: TrackStage, k: Status) => s.items.filter((i) => i.status === k).length

export function RoadmapTrack({ stages, labels }: { stages: TrackStage[]; labels: Record<Status, string> }) {
  const [active, setActive] = useState(stages[0]?.n ?? 1)
  const [revealRef, revealClass] = useReveal<HTMLDivElement>()
  const stage = stages.find((s) => s.n === active) ?? stages[0]
  if (!stage) return null
  const total = (k: Status) => stages.reduce((a, s) => a + count(s, k), 0)
  const lastLive = Math.max(...stages.filter((s) => count(s, 'live') > 0).map((s) => s.n), 1)
  const fill = ((stages.findIndex((s) => s.n === lastLive)) / Math.max(1, stages.length - 1)) * 100
  const onKey = (e: React.KeyboardEvent) => {
    const i = stages.findIndex((s) => s.n === active)
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null
    if (next === null) return
    e.preventDefault()
    const t = stages[(next + stages.length) % stages.length]
    setActive(t.n)
    document.getElementById(`stage-tab-${t.n}`)?.focus()
  }

  return (
    <div ref={revealRef} className={cn('mt-10', revealClass)}>
      <div className="flex flex-wrap gap-2 text-[12px] font-medium">
        {(['live', 'needs_setup', 'planned'] as Status[]).map((k) => {
          const P = PILL[k]
          return <span key={k} className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1', P.cls)}><P.Icon aria-hidden className="size-3.5" />{total(k)} {labels[k].toLowerCase()}</span>
        })}
      </div>

      <div role="tablist" aria-label="Roadmap stages" onKeyDown={onKey} className="relative mt-6 grid grid-cols-4 gap-2">
        <div aria-hidden className="absolute left-[12.5%] right-[12.5%] top-[22px] h-0.5 bg-[var(--border)]">
          <div className="mk-rail h-full bg-[var(--brand)]" style={{ width: `${fill}%` }} />
        </div>
        {stages.map((s) => {
          const on = s.n === active, hasLive = count(s, 'live') > 0
          return (
            <button key={s.n} id={`stage-tab-${s.n}`} role="tab" type="button" aria-selected={on} aria-controls="stage-panel" tabIndex={on ? 0 : -1} onClick={() => setActive(s.n)}
              className="group relative flex min-h-11 flex-col items-center gap-2 rounded-xl px-1 pb-2 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
              <span className={cn('relative z-10 flex size-11 items-center justify-center rounded-full border-2 text-[15px] font-bold tabular-nums transition-transform duration-200 group-hover:scale-105',
                hasLive ? 'border-transparent bg-[var(--brand)] text-inverse' : 'border-[var(--border-strong)] bg-surface text-muted',
                on && 'scale-110 shadow-lg')}>
                {on && hasLive && <span aria-hidden className="mk-ping absolute inset-0 rounded-full bg-[var(--brand)] opacity-40" />}
                <span className="relative">{s.n}</span>
              </span>
              <span className={cn('text-[12px] font-semibold leading-tight sm:text-[13px]', on ? 'text-foreground' : 'text-muted')}>{s.name}</span>
              <span className="hidden text-[11px] font-mono text-subtle sm:block">{s.when}</span>
            </button>
          )
        })}
      </div>

      <div id="stage-panel" role="tabpanel" aria-labelledby={`stage-tab-${stage.n}`} className="mt-4 rounded-2xl border border-[var(--border)] bg-surface p-5 sm:p-7">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[12px] font-mono text-subtle">Stage {stage.n} · {stage.when}</p>
            <h3 className="mt-1 text-[20px] font-bold tracking-tight">{stage.name}</h3>
            <p className="mt-1 text-[14px] text-muted">{stage.summary}</p>
          </div>
          <div className="w-full sm:w-56">
            <div role="img" aria-label={`${count(stage, 'live')} live, ${count(stage, 'needs_setup')} need your account, ${count(stage, 'planned')} planned`} className="flex h-2 overflow-hidden rounded-full bg-surface-hover">
              {(['live', 'needs_setup', 'planned'] as Status[]).map((k) => count(stage, k) > 0 && (
                <span key={k} style={{ width: `${(count(stage, k) / stage.items.length) * 100}%` }} className={cn('h-full transition-[width] duration-500', k === 'live' ? 'bg-success' : k === 'needs_setup' ? 'bg-info' : 'bg-[var(--border-strong)]')} />
              ))}
            </div>
            <p className="mt-1 text-right text-[11px] text-subtle tabular-nums">{count(stage, 'live') + count(stage, 'needs_setup')} of {stage.items.length} usable today</p>
          </div>
        </div>
        <ul key={stage.n} className="mt-5 grid gap-2.5 sm:grid-cols-2">
          {stage.items.map((it, i) => {
            const P = PILL[it.status], Icon = iconFor(it.text)
            return (
              <li key={it.text} className="mk-slide-in flex items-start gap-3 rounded-xl border border-[var(--border)] p-3 transition-colors hover:bg-surface-hover" style={{ animationDelay: `${i * 45}ms` }}>
                <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', P.tile)}><Icon aria-hidden className="size-[18px]" /></span>
                <span className="min-w-0">
                  <span className="block text-[13px] leading-snug text-foreground">{it.text}</span>
                  <span className={cn('mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold', P.cls)}><P.Icon aria-hidden className="size-3" />{labels[it.status]}</span>
                </span>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
