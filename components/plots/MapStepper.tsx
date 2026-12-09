// components/plots/MapStepper.tsx — where a project's plot map is: 1 Upload blueprint → 2 RE team building →
// 3 Review & approve → 4 Live. Display only; the page decides the step from the request and the published map.
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils/cn'

export const MAP_STEPS = ['Upload Blueprint', 'RE Team Building', 'Review & Approve', 'Live'] as const
export type MapStep = 1 | 2 | 3 | 4

export function MapStepper({ step }: { step: MapStep }) {
  return (
    <ol aria-label="Plot map set-up" className="grid grid-cols-4 gap-1.5 sm:gap-3">
      {MAP_STEPS.map((label, i) => {
        const n = (i + 1) as MapStep
        const done = n < step || step === 4
        const current = n === step
        return (
          <li key={label} aria-current={current ? 'step' : undefined} className="min-w-0">
            <div className={cn('h-1 rounded-full', done || current ? 'bg-brand' : 'bg-strong')} />
            <div className="mt-2 flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-1.5">
              <span aria-hidden className={cn('grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold',
                done ? 'bg-brand text-brand-foreground' : current ? 'border border-brand text-brand' : 'border border-strong text-subtle')}>
                {done ? <Check className="size-3" /> : n}
              </span>
              <span className={cn('text-[11px] leading-tight sm:text-[13px]', current ? 'font-semibold text-foreground' : 'text-muted')}>
                <span className="sr-only">Step {n}: </span>{label}{done && <span className="sr-only"> (done)</span>}
              </span>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
