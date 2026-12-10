'use client'
import * as React from 'react'
import { RioExpression } from '@/components/rio/RioExpression'
import { RioProvider, useRio } from '@/components/rio/RioProvider'
import { RIO_EXPRESSIONS, type RioExpressionName } from '@/lib/rio/expression'
import { rioExpress } from '@/lib/rio/bus'
import { Button } from '@/components/ui'
import { Toaster, toast } from '@/components/ui/toast'
import { RioMomentsHost } from '@/components/rio/RioMomentsHost'
import { RioSupportBubble } from '@/components/rio/RioSupportBubble'

const NOTE: Record<RioExpressionName, string> = {
  idle: 'Resting, breathing', blink: 'Eyelid frame (overlay)', thinking: 'Processing an answer', listening: 'Attentive, head tilted', happy: 'A task went well',
  wave: 'Welcome gesture', present: 'Introducing something', celebrate: 'A win or milestone', concerned: 'A gentle warning or error', sleeping: 'No activity', avatar: 'Compact still identity',
}

function Live() {
  const rio = useRio()
  return (
    <div className="surface-raised flex flex-wrap items-center gap-6 rounded-2xl border border-default bg-surface p-5">
      <RioExpression expression={rio.expression} paused={rio.paused} title={`Rio is ${rio.expression}`} className="h-40 w-auto" />
      <div className="space-y-2 text-[13px]">
        <p><span className="text-muted">Live expression: </span><b data-testid="live-expression">{rio.expression}</b></p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => toast.success('Saved')}>Success toast → happy</Button>
          <Button size="sm" variant="secondary" onClick={() => toast.error('Phone number looks wrong')}>Error toast → concerned</Button>
          <Button size="sm" variant="secondary" onClick={() => rioExpress('celebrate')}>Achievement → celebrate</Button>
          <Button size="sm" variant="secondary" onClick={() => rio.setMode('thinking')}>Thinking</Button>
          <Button size="sm" variant="secondary" onClick={() => rio.setMode('listening')}>Listening</Button>
          <Button size="sm" variant="secondary" onClick={() => rio.setMode('sleeping')}>Sleep</Button>
          <Button size="sm" variant="ghost" onClick={() => rio.setMode('idle')}>Idle</Button>
        </div>
      </div>
    </div>
  )
}

export function Showcase() {
  const [paused, setPaused] = React.useState(false)
  // Mounts the real Moments host with a fresh workspace key; point /api/rio/moments at a stub to preview each moment.
  const [hostKey, setHostKey] = React.useState<string | null>(null)
  return (
    <RioProvider>
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold">Rio, the character</h1>
          <p className="text-[13px] text-muted">One SVG, every expression driven by CSS. Reduced motion and hidden tabs stop the loops. Development only.</p>
        </header>
        <Live />
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          <Button size="sm" variant="secondary" onClick={() => setHostKey(`dev-${Date.now()}`)}>Check for a Moment</Button>
          <label className="inline-flex items-center gap-2"><input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} /> Pause loops</label></div>
        {hostKey && <RioMomentsHost key={hostKey} orgId="00000000-0000-4000-8000-000000000000" orgSlug={hostKey} />}
        <div className="flex items-center gap-3"><RioSupportBubble onOpen={() => toast.info('The launcher opens the assistant in the workspace')} /><span className="text-[12px] text-muted">The launcher follows the shared expression</span></div>
        <section aria-label="All expressions" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {RIO_EXPRESSIONS.map((e) => (
            <figure key={e} data-expression={e} className="surface-raised flex flex-col items-center gap-2 rounded-2xl border border-default bg-surface p-4 text-center">
              <RioExpression expression={e} paused={paused} title={`Rio, ${e}`} className="h-36 w-auto" />
              <figcaption className="text-[13px]"><b>{e}</b><span className="block text-[12px] text-muted">{NOTE[e]}</span></figcaption>
            </figure>
          ))}
        </section>
        <section aria-label="Small placements" className="surface-raised flex flex-wrap items-center gap-4 rounded-2xl border border-default bg-surface p-4">
          {(['size-6', 'size-8', 'size-11', 'size-16'] as const).map((c) => <RioExpression key={c} variant="head" expression="avatar" title="Rio avatar" className={c} />)}
          <span className="text-[12px] text-muted">avatar head at several sizes</span>
        </section>
      </main>
      <Toaster />
    </RioProvider>
  )
}
