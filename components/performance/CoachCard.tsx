// components/performance/CoachCard.tsx — Rio's coaching on My performance: up to three ranked next steps, each with a
// status pill and one line of why. Worked out by lib/performance/coach.ts from the person's own numbers (no AI call).
import Link from 'next/link'
import { ArrowRight, Flame, PhoneCall, Target, TrendingDown, TrendingUp, CalendarClock, Sparkles, Trophy } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Card, CardContent, StatusPill } from '@/components/ui'
import type { CoachPlay, CoachTone } from '@/lib/performance/coach'

const TONE: Record<CoachTone, { pill: 'danger' | 'warning' | 'success' | 'info'; label: string; tile: string }> = {
  danger: { pill: 'danger', label: 'Do now', tile: 'bg-danger-bg text-danger' },
  warning: { pill: 'warning', label: 'Needs attention', tile: 'bg-warning-bg text-warning' },
  info: { pill: 'info', label: 'Next', tile: 'bg-info-bg text-info' },
  success: { pill: 'success', label: 'Going well', tile: 'bg-success-bg text-success' },
}

function iconFor(id: string, tone: CoachTone): LucideIcon {
  if (id === 'waiting') return PhoneCall
  if (id.startsWith('target-')) return tone === 'success' ? TrendingUp : TrendingDown
  if (id === 'mission') return Target
  if (id.includes('followup')) return CalendarClock
  if (id === 'level') return Trophy
  if (id === 'streak') return Flame
  return Sparkles
}

export function CoachCard({ plays, orgSlug, own }: { plays: CoachPlay[]; orgSlug: string; own: boolean }) {
  const href = (h: CoachPlay['href']) => (!own || !h ? null : h === 'waiting' ? `/${orgSlug}/leads?focus=waiting` : `/${orgSlug}/today`)
  return (
    <Card className="lg:col-span-2">
      <CardContent className="p-5">
        <div className="flex items-center gap-2">
          <Sparkles aria-hidden className="size-4 text-brand" />
          <h2 className="text-[12px] font-semibold uppercase tracking-wide text-muted">Rio’s coaching</h2>
          <span className="text-[12px] text-subtle">· from {own ? 'your' : 'their'} numbers</span>
        </div>
        <ol className="stagger mt-3 space-y-2.5">
          {plays.map((p, i) => {
            const t = TONE[p.tone], Icon = iconFor(p.id, p.tone), to = href(p.href)
            return (
              <li key={p.id} className="surface-raised flex items-start gap-3 rounded-xl border border-default bg-surface p-3">
                <span aria-hidden className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${t.tile}`}><Icon className="size-[18px]" /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[14px] font-semibold text-foreground">{p.title}</p>
                    <StatusPill tone={t.pill}>{i === 0 && p.tone !== 'success' ? 'Do first' : t.label}</StatusPill>
                  </div>
                  <p className="mt-0.5 text-[13px] text-muted">{p.why}</p>
                </div>
                {to && <Link href={to} aria-label={`Open: ${p.title}`} className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-hover hover:text-foreground"><ArrowRight className="size-4" aria-hidden /></Link>}
              </li>
            )
          })}
        </ol>
      </CardContent>
    </Card>
  )
}
