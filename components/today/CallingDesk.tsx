'use client'
// components/today/CallingDesk.tsx — the calling desk on /today: the call queue on the left, the selected buyer on
// the right with one-tap Call / WhatsApp and one-tap outcome pills. An outcome is saved (POST /api/leads/[id]/outcome,
// which also schedules the next follow-up) and the desk moves straight to the next buyer — no page reload.
// On phones the same queue becomes one card at a time.
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Clock, ExternalLink, MapPin, MessageCircle, Phone, StickyNote } from 'lucide-react'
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

type Brief = { activities: { type: string; note: string; at: string; ago?: string }[]; units: { unitNumber: string; projectName: string }[] }
const ago = (iso: string) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return m < 60 ? `${Math.max(1, m)}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago` }
const inFuture = (d: Date) => Number.isFinite(d.getTime()) && d.getTime() > Date.now()
/** Quick callback times beside "Callback 5 PM" (worked out when tapped). */
const QUICK_TIMES: { label: string; at: () => Date }[] = [
  { label: 'In 2 hours', at: () => new Date(Date.now() + 2 * 3600_000) },
  { label: 'Tomorrow 10 AM', at: () => { const t = new Date(); t.setDate(t.getDate() + 1); t.setHours(10, 0, 0, 0); return t } },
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
  // The buyer's last notes and the units they asked about, loaded as each buyer comes up (kept for the session).
  const [briefs, setBriefs] = useState<Record<string, Brief | 'error'>>({})
  const brief = sel ? briefs[sel.id] : undefined
  useEffect(() => {
    if (!sel || briefs[sel.id]) return
    let gone = false
    fetch(`/api/leads/${sel.id}/brief`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((b: Brief) => { if (!gone) setBriefs((all) => ({ ...all, [sel.id]: { ...b, activities: b.activities.map((a) => ({ ...a, ago: ago(a.at) })) } })) })
      .catch(() => { if (!gone) setBriefs((all) => ({ ...all, [sel.id]: 'error' })) })
    return () => { gone = true }
  }, [sel, briefs])
  const [picking, setPicking] = useState(false)
  const [custom, setCustom] = useState('')

  function contact(l: Item, channel: 'call' | 'whatsapp') {
    void fetch(`/api/leads/${l.id}/contact`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channel }), keepalive: true }).catch(() => undefined)
    if (channel === 'call') window.location.assign(`tel:${l.phone}`)
    else window.open(`https://wa.me/${l.phone.replace(/\D/g, '')}`, '_blank', 'noopener')
  }

  async function record(p: (typeof PILLS)[number], at?: Date) {
    if (!sel) return
    if (at && !inFuture(at)) { setError('Pick a time in the future.'); return }
    setBusy(p.outcome); setError(null); setPicking(false)
    try {
      const res = await fetch(`/api/leads/${sel.id}/outcome`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ outcome: p.outcome, followUpAt: at ? at.toISOString() : followUpAt(p) }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not save. Try again.'); return }
      setDone((d) => ({ ...d, [sel.id]: at ? `Callback ${at.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : p.label }))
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
            {/* Context without leaving the call: what was said last, and what they asked about. */}
            {brief && brief !== 'error' && (brief.units.length > 0 || brief.activities.length > 0) && (
              <div className="space-y-2 rounded-xl border border-default bg-surface-sunken/50 p-3">
                {brief.units.length > 0 && (
                  <p className="flex items-start gap-1.5 text-[13px]"><MapPin aria-hidden className="mt-0.5 size-3.5 shrink-0 text-brand" />
                    <span>Asked about {brief.units.map((u) => `${u.unitNumber}${u.projectName ? ` (${u.projectName})` : ''}`).join(', ')}</span></p>
                )}
                {brief.activities.map((a, k) => (
                  <p key={k} className="flex items-start gap-1.5 text-[13px] text-foreground"><StickyNote aria-hidden className="mt-0.5 size-3.5 shrink-0 text-subtle" />
                    <span className="min-w-0"><span className="line-clamp-2">{a.note}</span><span className="text-[11px] text-subtle">{a.ago}</span></span></p>
                ))}
              </div>
            )}
            {brief === undefined && <div aria-hidden className="h-14 animate-pulse rounded-xl bg-surface-sunken" />}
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
                <button type="button" disabled={!!busy} onClick={() => setPicking((v) => !v)} aria-expanded={picking}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-default px-4 text-[13px] font-medium hover:bg-surface-hover disabled:opacity-60">
                  <Clock aria-hidden className="size-4" /> Callback at…
                </button>
              </div>
              {picking && (
                <div className="surface-raised mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-default bg-surface p-2.5">
                  {QUICK_TIMES.map((q) => (
                    <button key={q.label} type="button" disabled={!!busy} onClick={() => void record(PILLS[2], q.at())}
                      className="min-h-10 rounded-full bg-brand-light px-3.5 text-[13px] font-medium text-brand hover:bg-brand-light/70">{q.label}</button>
                  ))}
                  <label className="flex items-center gap-2 text-[13px]"><span className="sr-only">Custom date and time</span>
                    <input type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} className="field min-h-10 rounded-lg border border-default bg-surface px-2 text-[13px]" />
                  </label>
                  <button type="button" disabled={!custom || !!busy} onClick={() => void record(PILLS[2], new Date(custom))}
                    className="min-h-10 rounded-full border border-brand px-3.5 text-[13px] font-medium text-brand disabled:opacity-50">Set</button>
                </div>
              )}
              {error && <p className="mt-2 text-[12px] text-danger">{error}</p>}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
