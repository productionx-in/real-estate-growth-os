'use client'
// components/rio/RioMomentsHost.tsx — shows Rio's Moments inside the signed-in workspace (mounted only by the workspace
// layout, never on the website or sign-in pages). One moment per page load at most:
//   * an introduction (first login, or "meet the new Rio") as a dialog, once ever;
//   * a short daily greeting as a small card that leaves on its own, once a day.
// The server decides what is due (lib/rio/moments.ts) and which period it belongs to; `shown` is recorded first and only the
// first caller (fresh: true) displays it, so two tabs or a retry never show it twice. Nothing here reads business data.
import * as React from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { RioExpression } from '@/components/rio/RioExpression'
import { useRio } from '@/components/rio/RioProvider'
import { rioOpenAssistant } from '@/lib/rio/bus'
import type { Moment } from '@/lib/rio/moments'

const CARD_MS = 9000
const CHECKED = 're.rio.moments.checked'

async function report(orgId: string, key: string, action: 'dismissed' | 'acted') {
  try { await fetch(`/api/rio/moments/${key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, action }) }) } catch { /* best effort */ }
}

export function RioMomentsHost({ orgId, orgSlug }: { orgId: string; orgSlug: string }) {
  const rio = useRio()
  const [moment, setMoment] = React.useState<Moment | null>(null)
  const [hover, setHover] = React.useState(false)
  const { express } = rio

  // Ask once per page load (and once per tab session per workspace, so a reload does not ask again within a minute).
  React.useEffect(() => {
    let cancelled = false
    const key = `${CHECKED}:${orgSlug}`
    try { const t = Number(sessionStorage.getItem(key)); if (t && Date.now() - t < 60_000) return } catch { /* private mode: ask */ }
    const id = setTimeout(async () => {
      try { sessionStorage.setItem(key, String(Date.now())) } catch { /* private mode */ }
      try {
        const res = await fetch(`/api/rio/moments?orgId=${encodeURIComponent(orgId)}`, { cache: 'no-store' })
        if (!res.ok) return
        const { moment: m } = (await res.json()) as { moment: Moment | null }
        if (!m || cancelled) return
        const shown = await fetch(`/api/rio/moments/${m.key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, action: 'shown' }) })
        if (!shown.ok) return
        const { fresh } = (await shown.json()) as { fresh: boolean }
        if (!fresh || cancelled) return
        setMoment(m)
        express(m.expression, m.modal ? 3200 : 2600)
      } catch { /* a greeting is never worth an error */ }
    }, 1800)
    return () => { cancelled = true; clearTimeout(id) }
  }, [orgId, orgSlug, express])

  const close = React.useCallback((acted: boolean) => {
    setMoment((m) => { if (m) void report(orgId, m.key, acted ? 'acted' : 'dismissed'); return null })
  }, [orgId])

  // The daily card leaves on its own unless the person is looking at it.
  React.useEffect(() => {
    if (!moment || moment.modal || hover) return
    const id = setTimeout(() => close(false), CARD_MS)
    return () => clearTimeout(id)
  }, [moment, hover, close])

  if (!moment) return null
  const ask = () => { close(true); rioOpenAssistant() }

  if (moment.modal) {
    return (
      <Dialog open onOpenChange={(o) => { if (!o) close(false) }}>
        <DialogContent title={moment.title}>
          <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-start sm:text-left">
            <RioExpression expression={rio.expression === 'idle' ? moment.expression : rio.expression} paused={rio.paused} className="h-28 w-auto shrink-0" />
            <p className="text-[14px] leading-relaxed text-muted">{moment.body}</p>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => close(false)}>Not now</Button>
            <Button onClick={ask}>{moment.primary.label}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <div role="status" aria-live="polite" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} onFocus={() => setHover(true)} onBlur={() => setHover(false)}
      className="surface-raised fixed right-4 z-40 flex max-w-[min(320px,calc(100vw-2rem))] items-center gap-3 rounded-2xl border border-default bg-surface py-2.5 pl-3 pr-2 shadow-md bottom-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom)+88px)] md:right-6 md:bottom-28">
      <RioExpression variant="head" expression="avatar" className="size-9 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] leading-snug text-foreground">{moment.title}</p>
        <button type="button" onClick={ask} className="mt-0.5 inline-flex min-h-8 items-center text-[13px] font-semibold text-brand hover:underline">{moment.primary.label}</button>
      </div>
      <button type="button" aria-label="Dismiss" onClick={() => close(false)} className="grid size-9 shrink-0 place-items-center rounded-full text-subtle hover:bg-surface-hover hover:text-foreground">
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  )
}
