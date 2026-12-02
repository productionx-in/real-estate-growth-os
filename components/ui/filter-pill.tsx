'use client'
// components/ui/filter-pill.tsx — the one filter control for list toolbars (Leads and others): a rounded pill that
// shows its label when nothing is chosen and the choice (or a count) when something is, highlighted while active.
// MultiFilterPill ticks several values and applies them once the menu closes; SingleFilterPill picks one.
import * as React from 'react'
import { useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

export const FilterPillTrigger = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }>(
  ({ active, className, children, ...props }, ref) => (
    <button ref={ref} type="button" {...props}
      className={cn('inline-flex h-9 max-w-[14rem] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:h-8',
        active ? 'border-brand bg-brand-light text-brand' : 'border-default bg-surface text-foreground hover:bg-surface-hover', className)}>
      <span className="truncate">{children}</span>
      <ChevronDown aria-hidden className="size-3.5 shrink-0 opacity-70" />
    </button>
  ),
)
FilterPillTrigger.displayName = 'FilterPillTrigger'

export function MultiFilterPill<T extends string>({ label, options, labels, value, onChange }: {
  label: string
  options: readonly T[]
  labels: Record<T, string>
  value: T[] | undefined
  onChange: (next: T[] | undefined) => void
}) {
  // Ticks collect while the menu is open and apply once when it closes (one page load, no lost ticks).
  const [draft, setDraft] = useState<T[] | null>(null)
  const chosen = draft ?? value ?? []
  const summary = chosen.length === 0 ? label : chosen.length === 1 ? labels[chosen[0]] : `${label} · ${chosen.length}`
  return (
    <DropdownMenu onOpenChange={(open) => {
      if (open) { setDraft(value ?? []); return }
      if (draft && draft.join() !== (value ?? []).join()) onChange(draft.length ? options.filter((o) => draft.includes(o)) : undefined)
      setDraft(null)
    }}>
      <DropdownMenuTrigger asChild><FilterPillTrigger active={chosen.length > 0} aria-label={`${label} filter`}>{summary}</FilterPillTrigger></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
        {options.map((o) => (
          <DropdownMenuCheckboxItem key={o} checked={chosen.includes(o)}
            onCheckedChange={(on) => setDraft((d) => { const cur = d ?? value ?? []; return on ? [...cur, o] : cur.filter((c) => c !== o) })}>
            {labels[o]}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function SingleFilterPill({ label, options, value, onChange }: {
  /** Shown when nothing is chosen, and as the "clear" option (e.g. "Any project"). */
  label: string
  options: { id: string; label: string }[]
  value: string | undefined
  onChange: (next: string | undefined) => void
}) {
  const current = options.find((o) => o.id === value)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><FilterPillTrigger active={!!current} aria-label={`${label} filter`}>{current?.label ?? label}</FilterPillTrigger></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
        <DropdownMenuItem onSelect={() => onChange(undefined)}>
          <span className="inline-flex w-4 justify-center">{!current && <Check aria-hidden className="size-3.5" />}</span>{label}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {options.map((o) => (
          <DropdownMenuItem key={o.id} onSelect={() => onChange(o.id)}>
            <span className="inline-flex w-4 justify-center">{o.id === value && <Check aria-hidden className="size-3.5" />}</span>{o.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
