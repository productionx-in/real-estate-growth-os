'use client'
// components/rio/RioMomentsHost.tsx — shows Rio's Moments inside the signed-in workspace (mounted only by the workspace
// layout, never on the website or sign-in pages). The server holds a priority queue and returns the one moment that is due:
//   P1 an achievement celebration (central dialog, confetti)   P2 an introduction (dialog, once ever)
//   P3 the daily hello (small card)                            P4 a progress milestone or due reminder (small card)
// Only one moment is on screen at a time, and none is shown while the tab is hidden, the person is typing in a field or a
// form, or another dialog is open: the check simply tries again a few seconds later. `shown` is recorded only when a moment
// is actually displayed, and only the first caller (fresh: true) displays it, so two tabs or devices never show it twice.
// Everything displayed comes from the server; this component never computes a fact.
import * as React from 'react'
import { useRouter } from 'next/navigation'
import { X } from 'lucide-react'
import { Button } from '@/components/ui'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { RioCelebration } from '@/components/rio/RioCelebration'
import { RioExpression } from '@/components/rio/RioExpression'
import { useRio } from '@/components/rio/RioProvider'
import { rioOpenAssistant } from '@/lib/rio/bus'
import { shouldDefer } from '@/lib/rio/milestones'
import type { Moment, MomentRoute } from '@/lib/rio/moments'

const CARD_MS = 9000
const POLL_MS = 150_000
const RETRY_MS = 8000
const MIN_GAP_MS = 20_000

/** Where each action goes, inside the workspace. */
export const ROUTES: Record<MomentRoute, string> = { performance: '/performance?me=1', achievements: '/performance/achievements', today: '/today', visits: '/visits' }

async function report(orgId: string, key: string, action: 'dismissed' | 'acted') {
  try { await fetch(`/api/rio/moments/${encodeURIComponent(key)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, action }) }) } catch { /* best effort */ }
}

/** Reads the page for "is someone busy?": typing in a field or form, or another dialog open. */
function pageBusy(overlayShowing: boolean) {
  const a = document.activeElement as HTMLElement | null
  const editing = !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable || !!a.closest?.('form'))
  const dialogOpen = !!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')
  return shouldDefer({ hidden: document.hidden, editing, dialogOpen, overlayShowing })
}

export function RioMomentsHost({ orgId, orgSlug }: { orgId: string; orgSlug: string }) {
  const rio = useRio()
  const router = useRouter()
  const [moment, setMoment] = React.useState<Moment | null>(null)
  const [name, setName] = React.useState('')
  const [hover, setHover] = React.useState(false)
  const showing = React.useRef(false)
  const lastCheck = React.useRef(0)
  const { express } = rio

  const check = React.useCallback(async (isCancelled: () => boolean) => {
    if (showing.current || Date.now() - lastCheck.current < MIN_GAP_MS) return
    lastCheck.current = Date.now()
    try {
      const res = await fetch(`/api/rio/moments?orgId=${encodeURIComponent(orgId)}`, { cache: 'no-store' })
      if (!res.ok) return
      const { moment: m, name: who } = (await res.json()) as { moment: Moment | null; name?: string }
      if (!m || isCancelled()) return
      // Hold back while someone is busy; the next poll (or retry) asks again, and nothing is recorded yet.
      for (let tries = 0; pageBusy(showing.current); tries += 1) {
        if (tries >= 20 || isCancelled()) return
        await new Promise((r) => setTimeout(r, RETRY_MS))
      }
      if (showing.current) return
      const shown = await fetch(`/api/rio/moments/${encodeURIComponent(m.key)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, action: 'shown' }) })
      if (!shown.ok) return
      const { fresh } = (await shown.json()) as { fresh: boolean }
      if (!fresh || isCancelled()) return
      showing.current = true
      setName(who ?? '')
      setMoment(m)
      express(m.expression, m.modal ? 3200 : 2600)
    } catch { /* a greeting is never worth an error */ }
  }, [orgId, express])

  // Ask shortly after load, then every few minutes while the tab is open (milestones can arrive while someone works).
  React.useEffect(() => {
    let cancelled = false
    const isCancelled = () => cancelled
    const first = setTimeout(() => void check(isCancelled), 1800)
    const poll = setInterval(() => { if (!document.hidden) void check(isCancelled) }, POLL_MS)
    const onVisible = () => { if (!document.hidden) void check(isCancelled) }
    document.addEventListener('visibilitychange', onVisible)
    return () => { cancelled = true; clearTimeout(first); clearInterval(poll); document.removeEventListener('visibilitychange', onVisible) }
  }, [check])

  const close = React.useCallback((acted: boolean) => {
    setMoment((m) => { if (m) void report(orgId, m.key, acted ? 'acted' : 'dismissed'); return null })
    showing.current = false
  }, [orgId])

  // A small card leaves on its own unless the person is looking at it.
  React.useEffect(() => {
    if (!moment || moment.modal || hover) return
    const id = setTimeout(() => close(false), CARD_MS)
    return () => clearTimeout(id)
  }, [moment, hover, close])

  if (!moment) return null
  const go = () => {
    const to = moment.primary.to
    close(true)
    if (moment.primary.action === 'assistant' || !to) rioOpenAssistant()
    else router.push(`/${orgSlug}${ROUTES[to]}`)
  }

  if (moment.kind === 'achievement') {
    return <RioCelebration moment={moment} name={name} expression={rio.expression === 'idle' ? moment.expression : rio.expression} paused={rio.paused} onDismiss={() => close(false)} onView={go} />
  }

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
            <Button onClick={go}>{moment.primary.label}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <div role="status" aria-live="polite" data-rio-card={moment.kind} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} onFocus={() => setHover(true)} onBlur={() => setHover(false)}
      className="surface-raised fixed right-4 z-40 flex max-w-[min(320px,calc(100vw-2rem))] items-center gap-3 rounded-2xl border border-default bg-surface py-2.5 pl-3 pr-2 shadow-md bottom-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom)+88px)] md:right-6 md:bottom-28">
      <RioExpression variant="head" expression="avatar" className="size-9 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium leading-snug text-foreground">{moment.title}</p>
        {moment.body && <p className="mt-0.5 text-[12px] leading-snug text-muted">{moment.body}</p>}
        <button type="button" onClick={go} className="mt-0.5 inline-flex min-h-8 items-center text-[13px] font-semibold text-brand hover:underline">{moment.primary.label}</button>
      </div>
      <button type="button" aria-label="Dismiss" onClick={() => close(false)} className="grid size-9 shrink-0 place-items-center rounded-full text-subtle hover:bg-surface-hover hover:text-foreground">
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  )
}
