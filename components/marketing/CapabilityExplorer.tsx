'use client'
// components/marketing/CapabilityExplorer.tsx — the capability register as a small app: pick an area on the left, filter by what
// a capability needs (ready, connect your account, partial), search, and read the selected one in a detail panel. Every item
// stays in the HTML (inactive areas are hidden, not removed), so the page reads the same to search engines and screen readers.
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, CheckCircle2, CircleDashed, Plug, Search } from 'lucide-react'
import { cn } from '@/lib/utils/cn'

export interface ExplorerItem { id: string; name: string; summary: string; note?: string; needs: 'ready' | 'connect' | 'partial' }
export interface ExplorerGroup { id: string; label: string; blurb: string; page?: { href: string; label: string }; items: ExplorerItem[] }

const NEEDS = {
  ready: { label: 'Ready to use', icon: CheckCircle2, cls: 'border-success/25 bg-success-bg text-success' },
  connect: { label: 'Connect your account', icon: Plug, cls: 'border-warning/30 bg-warning-bg text-warning' },
  partial: { label: 'Partial', icon: CircleDashed, cls: 'border-default bg-surface-muted text-muted' },
} as const
type Needs = keyof typeof NEEDS
const FILTERS: { id: 'all' | Needs; label: string }[] = [{ id: 'all', label: 'All' }, { id: 'ready', label: 'Ready' }, { id: 'connect', label: 'Needs your account' }, { id: 'partial', label: 'Partial' }]

export function NeedsChip({ needs, className }: { needs: Needs; className?: string }) {
  const n = NEEDS[needs]
  return <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium', n.cls, className)}><n.icon className="size-3" aria-hidden="true" />{n.label}</span>
}

export function CapabilityExplorer({ groups }: { groups: ExplorerGroup[] }) {
  const [gid, setGid] = useState(groups[0].id)
  const [filter, setFilter] = useState<'all' | Needs>('all')
  const [q, setQ] = useState('')
  const [pick, setPick] = useState<Record<string, string>>({})
  const query = q.trim().toLowerCase()
  const searching = query.length > 0
  const counts = useMemo(() => Object.fromEntries(groups.map((g) => [g.id, g.items.filter((i) => (filter === 'all' || i.needs === filter) && (!searching || `${i.name} ${i.summary}`.toLowerCase().includes(query))).length])), [groups, filter, query, searching])
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  const active = groups.find((g) => g.id === gid) ?? groups[0]
  const shown = (g: ExplorerGroup) => g.items.filter((i) => (filter === 'all' || i.needs === filter) && (!searching || `${i.name} ${i.summary}`.toLowerCase().includes(query)))
  // While searching, show matches from every area in the first area that has one.
  const current = searching && counts[active.id] === 0 ? groups.find((g) => counts[g.id] > 0) ?? active : active
  return (
    <div className="mt-8 overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)] shadow-sm">
      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3">
        <label className="relative min-w-0 flex-1 basis-56">
          <span className="sr-only">Search capabilities</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--foreground-subtle)]" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, for example “follow-up” or “plot”" className="min-h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] pl-9 pr-3 text-[14px] outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/25" />
        </label>
        <div role="group" aria-label="What it needs" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}
              className={cn('min-h-9 rounded-full border px-3 text-[13px] font-semibold transition-colors', filter === f.id ? 'border-[var(--brand)] bg-[var(--brand-light)] text-[var(--brand)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--foreground-muted)] hover:text-[var(--foreground)]')}>{f.label}</button>
          ))}
        </div>
      </div>
      <div className="grid lg:grid-cols-[230px_1fr]">
        <div role="tablist" aria-label="Capability areas" aria-orientation="vertical" className="flex gap-1 overflow-x-auto border-b border-[var(--border)] p-2 lg:flex-col lg:overflow-visible lg:border-b-0 lg:border-r">
          {groups.map((g) => {
            const on = g.id === current.id
            return (
              <button key={g.id} type="button" role="tab" id={`cap-tab-${g.id}`} aria-selected={on} aria-controls={`cap-panel-${g.id}`} tabIndex={on ? 0 : -1} onClick={() => setGid(g.id)}
                onKeyDown={(e) => { const i = groups.findIndex((x) => x.id === g.id); const n = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? i - 1 : -1; if (n >= 0) { e.preventDefault(); const t = groups[(n + groups.length) % groups.length]; setGid(t.id); document.getElementById(`cap-tab-${t.id}`)?.focus() } }}
                className={cn('flex min-h-11 shrink-0 items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-[14px] font-semibold transition-colors', on ? 'bg-[var(--brand-light)] text-[var(--brand)]' : 'text-[var(--foreground-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]')}>
                <span>{g.label}</span>
                <span aria-label={`${counts[g.id]} capabilities`} className={cn('rounded-full px-1.5 text-[11px] tabular-nums', on ? 'bg-[var(--surface)]' : 'bg-[var(--surface-hover)]', counts[g.id] === 0 && 'opacity-50')}>{counts[g.id]}</span>
              </button>
            )
          })}
        </div>
        <div className="min-w-0 p-4 sm:p-5">
          {groups.map((g) => {
            const items = shown(g)
            const on = g.id === current.id
            const sel = items.find((i) => i.id === pick[g.id]) ?? items[0]
            return (
              <div key={g.id} role="tabpanel" id={`cap-panel-${g.id}`} aria-labelledby={`cap-tab-${g.id}`} hidden={!on}>
                <p className="text-[13px] text-[var(--foreground-muted)]">{g.blurb}</p>
                {items.length === 0 ? (
                  <p className="mt-6 rounded-xl border border-dashed border-[var(--border-strong)] p-6 text-center text-[14px] text-[var(--foreground-muted)]">{total === 0 ? 'Nothing matches. Clear the search or the filter.' : 'Nothing here matches that filter.'}</p>
                ) : (
                  <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
                    <ul className="space-y-1.5" aria-label={`${g.label} capabilities`}>
                      {items.map((i) => (
                        <li key={i.id}>
                          <button type="button" aria-pressed={sel?.id === i.id} onClick={() => setPick((p) => ({ ...p, [g.id]: i.id }))}
                            className={cn('flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-[14px] font-medium transition-colors', sel?.id === i.id ? 'border-[var(--brand)] bg-[var(--brand-light)] text-[var(--brand)]' : 'border-[var(--border)] hover:bg-[var(--surface-hover)]')}>
                            <span className="min-w-0">{i.name}</span>
                            {i.needs !== 'ready' && <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', i.needs === 'connect' ? 'bg-warning' : 'bg-[var(--foreground-subtle)]')} />}
                          </button>
                        </li>
                      ))}
                    </ul>
                    {sel && (
                      <div key={sel.id} aria-live="polite" className="mk-slide-in h-fit rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-5">
                        <NeedsChip needs={sel.needs} />
                        <h3 className="mt-3 text-[18px] font-bold leading-snug">{sel.name}</h3>
                        <p className="mt-2 text-[14px] leading-relaxed text-[var(--foreground-muted)]">{sel.summary}</p>
                        <dl className="mt-4 space-y-2 border-t border-[var(--border)] pt-3 text-[13px]">
                          <div><dt className="font-semibold">What it needs</dt><dd className="mt-0.5 text-[var(--foreground-muted)]">{sel.needs === 'ready' ? 'Nothing to connect. Works from day one.' : sel.note ?? (sel.needs === 'connect' ? 'Your own account connected; we set it up with you.' : 'Only the part described is available today.')}</dd></div>
                        </dl>
                        {g.page && <Link href={g.page.href} className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--brand)] hover:underline">More on {g.page.label} <ArrowRight className="size-3.5" aria-hidden="true" /></Link>}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
