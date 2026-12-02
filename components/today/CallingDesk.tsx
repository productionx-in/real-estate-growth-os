'use client'
// components/today/CallingDesk.tsx — the calling desk on /today: the call queue on the left, the selected buyer on
// the right with one-tap Call / WhatsApp and one-tap outcome pills. An outcome is saved (POST /api/leads/[id]/outcome,
// which also schedules the next follow-up) and the desk moves straight to the next buyer — no page reload.
// On phones the same queue becomes one card at a time.
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ExternalLink, MessageCircle, Phone } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { OUTCOME_RULES, type Outcome } from '@/lib/follow-ups/outcomes'
import type { MyDayLead } from '@/lib/dal/follow-ups'

type Item = MyDayLead & { bucket: 'waiting' | 'overdue' | 'today' }
const BUCKET = { waiting: 'Call now', overdue: 'Overdue', today: 'Later today' } as const
const PILLS: { outcome: Outcome; label: string; minutes?: number; atHour?: number }[] = [
  { outcome: 'no_answer', label: 'No answer' },
  { outcome: 'busy', label: 'Busy' },
  { outcome: 'call_back', label: 'Callback 5 PM', atHour: 17 },
  { outcome: 'interested', label: 'Interested' },
  { outcome: 'site_visit_booked', label: 'Visit booked' },
  { outcome: 'not_interested', label: 'Not interested' },
]

function followUpAt(p: (typeof PILLS)[number], now = new Date()): string | null {
  const rule = OUTCOME_RULES[p.outcome]
  if (!rule.requiresFollowUp) return null
  if (p.atHour !== undefined) {
    const t = new Date(now); t.setHours(p.atHour, 0, 0, 0)
    if (t.getTime() <= now.getTime() + 10 * 60_000) t.setDate(t.getDate() + 1) // already past 5 PM: tomorrow
    return t.toISOString()
  }
  return new Date(now.getTime() + (p.minutes ?? rule.defaultFollowUpMinutes ?? 120) * 60_000).toISOString()
}

export function CallingDesk({ orgSlug, waiting, overdue, today }: { orgSlug: string; waiting: MyDayLead[]; overdue: MyDayLead[]; today: MyDayLead[] }) {
  const router = useRouter()
  // One row per buyer, in the most urgent list they appear in.
  const queue = useMemo<Item[]>(() => {
    const seen = new Set<string>()
    return [
      ...waiting.map((l) => ({ ...l, bucket: 'waiting' as const })),
      ...overdue.map((l) => ({ ...l, bucket: 'overdue' as const })),
      ...today.map((l) => ({ ...l, bucket: 'today' as const })),
    ].filter((l) => (seen.has(l.id) ? false : (seen.add(l.id), true)))
  }, [waiting, overdue, today])
  const [done, setDone] = useState<Record<string, string>>({})
  const left = queue.filter((l) => !done[l.id])
  const [selectedId, setSelectedId] = useState<string | null>(left[0]?.id ?? null)
  const sel = left.find((l) => l.id === selectedId) ?? left[0] ?? null
  const [busy, setBusy] = useState<Outcome | null>(null)
  const [error, setError] = useState<string | null>(null)

  function contact(l: Item, channel: 'call' | 'whatsapp') {
    void fetch(`/api/leads/${l.id}/contact`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channel }), keepalive: true }).catch(() => undefined)
    if (channel === 'call') window.location.assign(`tel:${l.phone}`)
    else window.open(`https://wa.me/${l.phone.replace(/\D/g, '')}`, '_blank', 'noopener')
  }

  async function record(p: (typeof PILLS)[number]) {
    if (!sel) return
    setBusy(p.outcome); setError(null)
    try {
      const res = await fetch(`/api/leads/${sel.id}/outcome`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ outcome: p.outcome, followUpAt: followUpAt(p) }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not save. Try again.'); return }
      setDone((d) => ({ ...d, [sel.id]: p.label }))
      const next = left[left.findIndex((l) => l.id === sel.id) + 1] ?? left.find((l) => l.id !== sel.id) ?? null
      setSelectedId(next?.id ?? null)
      if (left.length <= 1) router.refresh()
    } finally { setBusy(null) }
  }

  if (!queue.length) return null
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(260px,340px)_1fr]">
      <ol aria-label="Call queue" className="surface-raised hidden max-h-[70vh] overflow-y-auto rounded-2xl border border-default bg-surface p-1.5 lg:block">
        {queue.map((l) => (
          <li key={l.id}>
            <button type="button" onClick={() => setSelectedId(l.id)} disabled={!!done[l.id]} aria-current={sel?.id === l.id ? 'true' : undefined}
              className={cn('flex min-h-12 w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left', sel?.id === l.id ? 'bg-brand-light' : 'hover:bg-surface-hover', done[l.id] && 'opacity-50')}>
              <span className="min-w-0"><span className="block truncate text-[14px] font-medium">{l.name}</span><span className="block truncate text-[12px] text-muted">{done[l.id] ? `✓ ${done[l.id]}` : `${BUCKET[l.bucket]}${l.project ? ` · ${l.project.name}` : ''}`}</span></span>
              <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium', l.bucket === 'waiting' ? 'bg-danger-bg text-danger' : l.bucket === 'overdue' ? 'bg-warning-bg text-warning' : 'bg-surface-sunken text-muted')}>{BUCKET[l.bucket]}</span>
            </button>
          </li>
        ))}
      </ol>
      <section aria-live="polite" className="surface-raised rounded-2xl border border-default bg-surface p-5">
        {!sel ? (
          <div className="py-10 text-center"><p className="text-[16px] font-semibold">Queue cleared</p><p className="mt-1 text-[13px] text-muted">Every buyer here has an outcome and a next step.</p></div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-[12px] font-medium text-muted">{BUCKET[sel.bucket]} · {left.length} left</p>
                <h2 className="text-[22px] font-semibold tracking-tight">{sel.name}</h2>
                <p className="text-[13px] text-muted">{[sel.project?.name, sel.source?.replace(/_/g, ' '), sel.assignee?.full_name].filter(Boolean).join(' · ')}</p>
              </div>
              <Link href={`/${orgSlug}/leads/${sel.id}`} className="inline-flex min-h-11 items-center gap-1 text-[13px] font-medium text-brand hover:underline">Full lead <ExternalLink className="size-3.5" aria-hidden /></Link>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => contact(sel, 'call')} className="btn-primary inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-brand px-5 text-[15px] font-semibold text-brand-foreground hover:bg-brand-hover sm:flex-none"><Phone className="size-5" aria-hidden /> Call {sel.phone}</button>
              <button type="button" onClick={() => contact(sel, 'whatsapp')} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-default px-5 text-[15px] font-semibold hover:bg-surface-hover"><MessageCircle className="size-5" aria-hidden /> WhatsApp</button>
            </div>
            <div>
              <p className="mb-2 text-[12px] font-medium text-muted">How did it go? One tap saves it and opens the next buyer.</p>
              <div className="flex flex-wrap gap-2">
                {PILLS.map((p) => (
                  <button key={p.outcome + p.label} type="button" disabled={!!busy} onClick={() => void record(p)}
                    className={cn('min-h-11 rounded-full border px-4 text-[13px] font-medium transition-colors disabled:opacity-60',
                      OUTCOME_RULES[p.outcome].tone === 'positive' ? 'border-success/40 text-success hover:bg-success-bg' : OUTCOME_RULES[p.outcome].tone === 'negative' ? 'border-danger/30 text-danger hover:bg-danger-bg' : 'border-default hover:bg-surface-hover')}>
                    {busy === p.outcome ? 'Saving…' : p.label}
                  </button>
                ))}
              </div>
              {error && <p className="mt-2 text-[12px] text-danger">{error}</p>}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
