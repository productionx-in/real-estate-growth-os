'use client'
// components/marketing/visual/OutcomeCards.tsx — "what changes" cards with an icon tile, a soft pointer-follow tilt on
// mouse (never on touch, never with reduced motion) and a reveal on scroll. Text is exactly what the page supplies.
import { Tilt } from '@/components/ui'
import { iconFor } from './icons'
import { useReveal } from './useReveal'

export function OutcomeCards({ items }: { items: { title: string; body: string }[] }) {
  const [revealRef, revealClass] = useReveal<HTMLDivElement>()
  return (
    <div ref={revealRef} className={`mt-8 grid gap-5 md:grid-cols-3 ${revealClass}`}>
      {items.map((o, i) => {
        const Icon = iconFor(`${o.title} ${o.body}`)
        return (
          <Tilt key={o.title} className="group relative overflow-hidden rounded-2xl border border-[var(--border)] bg-surface p-6 transition-shadow duration-300 hover:shadow-lg" style={{ transitionDelay: `${i * 80}ms` }}>
            <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 origin-left scale-x-0 bg-[var(--brand)] transition-transform duration-500 group-hover:scale-x-100" />
            <span className="relative flex size-12 items-center justify-center rounded-xl bg-brand-light text-brand transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110">
              <Icon aria-hidden className="size-6" />
            </span>
            <h3 className="mt-4 text-[17px] font-semibold">{o.title}</h3>
            <p className="mt-2 text-[14px] leading-relaxed text-muted">{o.body}</p>
          </Tilt>
        )
      })}
    </div>
  )
}
