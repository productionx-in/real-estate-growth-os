'use client'
// components/rio/RioCelebration.tsx — the central dialog for a verified achievement (Rio Moments P1). Rio celebrates, the
// milestone's own title and the numbers behind it come straight from the database (lib/rio/milestones-server.ts), and a light
// CSS confetti burst plays once. The confetti is removed under prefers-reduced-motion (app/globals.css); everything else stays.
import * as React from 'react'
import { Button } from '@/components/ui'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { RioExpression } from '@/components/rio/RioExpression'
import type { Moment } from '@/lib/rio/moments'

const COLOURS = ['var(--brand)', 'var(--success)', 'var(--warning)', 'var(--info)', 'var(--rio-cyan)']
const PIECES = Array.from({ length: 22 }, (_, i) => ({
  x: `${6 + ((i * 37) % 88)}%`, d: `${((i * 53) % 70) / 100}s`, c: COLOURS[i % COLOURS.length],
  dx: `${((i % 2 ? 1 : -1) * (14 + ((i * 29) % 46)))}px`, rot: `${(i % 2 ? 1 : -1) * (180 + ((i * 41) % 360))}deg`,
}))

export function RioCelebration({ moment, name, expression, paused, onDismiss, onView }: {
  moment: Moment; name: string; expression: Parameters<typeof RioExpression>[0]['expression']; paused: boolean; onDismiss: () => void; onView: () => void
}) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onDismiss() }}>
      <DialogContent title={moment.title} data-rio-celebration>
        {moment.confetti && (
          <div className="rio-confetti" aria-hidden="true" data-testid="rio-confetti">
            {PIECES.map((p, i) => <span key={i} style={{ '--x': p.x, '--d': p.d, '--c': p.c, '--dx': p.dx, '--rot': p.rot } as React.CSSProperties} />)}
          </div>
        )}
        <div className="flex flex-col items-center gap-3 text-center">
          <RioExpression expression={expression} paused={paused} className="h-28 w-auto shrink-0" />
          <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">{name}</p>
          <h3 className="text-[20px] font-bold leading-tight text-foreground" data-testid="rio-celebration-headline">{moment.headline}</h3>
          <p className="max-w-[34ch] text-[14px] leading-relaxed text-muted">{moment.body}</p>
          {moment.facts && moment.facts.length > 0 && (
            <dl className="surface-raised mt-1 w-full rounded-2xl border border-default bg-surface-raised px-4 py-3 text-left text-[13px]">
              {moment.facts.map((f) => (
                <div key={f.label} className="flex items-baseline justify-between gap-4 py-0.5">
                  <dt className="text-muted">{f.label}</dt>
                  <dd className="text-right font-semibold text-foreground">{f.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={onDismiss}>Dismiss</Button>
          <Button onClick={onView}>{moment.primary.label}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
