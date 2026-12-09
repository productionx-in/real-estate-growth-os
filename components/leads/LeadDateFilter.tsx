'use client'
// components/leads/LeadDateFilter.tsx — "Date added" filter for the leads list: quick presets (today, this month…),
// a month picker and a custom from–to range. Days are India time; the server re-validates (lib/leads/view-filters).
import { useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui'
import { FilterPillTrigger } from '@/components/ui/filter-pill'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { CREATED, createdLabel, isoDay, istDay, monthRange, type Created, type LeadFilters } from '@/lib/leads/view-filters'

type DateFilter = Pick<LeadFilters, 'created' | 'from' | 'to'>

const inputClass = 'h-9 w-full rounded-lg border border-default bg-surface px-2 text-[13px] tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]'

export function LeadDateFilter({ value, onChange }: { value: DateFilter; onChange: (next: DateFilter) => void }) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(value.from ?? '')
  const [to, setTo] = useState(value.to ?? '')
  const today = istDay(new Date())
  const label = createdLabel(value)
  const pick = (next: DateFilter) => { onChange(next); setOpen(false) }
  // Typing in a field must not trigger the menu's type-to-select.
  const keep = (e: React.KeyboardEvent) => { if (e.key !== 'Escape') e.stopPropagation() }
  const validRange = (!!isoDay(from) || !!isoDay(to)) && (!from || !!isoDay(from)) && (!to || !!isoDay(to))

  return (
    <DropdownMenu open={open} onOpenChange={(o) => { setOpen(o); if (o) { setFrom(value.from ?? ''); setTo(value.to ?? '') } }}>
      <DropdownMenuTrigger asChild>
        <FilterPillTrigger active={!!label} aria-label="Date added filter">{label ? `Added: ${label}` : 'Any date'}</FilterPillTrigger>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" collisionPadding={8}
        className="w-[min(20rem,calc(100vw-1rem))] max-h-[min(34rem,50dvh)] sm:max-h-[min(34rem,80dvh)] overflow-y-auto overscroll-contain">
        <DropdownMenuItem onSelect={() => pick({})}>
          <span className="inline-flex w-4 justify-center">{!label && <Check aria-hidden className="size-3.5" />}</span>Any date
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {(Object.keys(CREATED) as Created[]).map((id) => (
          <DropdownMenuItem key={id} onSelect={() => pick({ created: id })}>
            <span className="inline-flex w-4 justify-center">{value.created === id && !value.from && !value.to && <Check aria-hidden className="size-3.5" />}</span>{CREATED[id]}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <div className="space-y-3 px-2 py-2">
          <label className="block text-[12px] font-medium text-muted">
            Month
            <input type="month" className={`${inputClass} mt-1`} max={today.slice(0, 7)} onKeyDown={keep}
              value={value.from && value.to && monthRange(value.from.slice(0, 7)).from === value.from && monthRange(value.from.slice(0, 7)).to === value.to ? value.from.slice(0, 7) : ''}
              onChange={(e) => { if (/^\d{4}-\d{2}$/.test(e.target.value)) pick(monthRange(e.target.value)) }} />
          </label>
          <fieldset className="space-y-1.5">
            <legend className="text-[12px] font-medium text-muted">Date range</legend>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] text-subtle">From
                <input type="date" className={`${inputClass} mt-0.5`} value={from} max={to || today} onKeyDown={keep} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label className="text-[11px] text-subtle">To
                <input type="date" className={`${inputClass} mt-0.5`} value={to} min={from || undefined} max={today} onKeyDown={keep} onChange={(e) => setTo(e.target.value)} />
              </label>
            </div>
            <Button size="sm" className="w-full" disabled={!validRange}
              onClick={() => pick({ from: isoDay(from), to: isoDay(to) })}>Apply dates</Button>
          </fieldset>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
