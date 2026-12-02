'use client'
// components/analytics/CustomRangeForm.tsx — Reports → Custom: two India-day dates, submitted as a plain GET so the
// range lives in the URL (shareable; the server validates it, lib/reports/range.ts).
import { useState } from 'react'
import { CalendarRange } from 'lucide-react'
import { Button, Input } from '@/components/ui'
import { cn } from '@/lib/utils/cn'

export function CustomRangeForm({ action, report, active, from, to, max }: { action: string; report: string; active: boolean; from: string; to: string; max: string }) {
  const [open, setOpen] = useState(active)
  if (!open) {
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} className={cn(active && 'bg-surface-hover')}>
        <CalendarRange aria-hidden /> Custom
      </Button>
    )
  }
  return (
    <form action={action} method="get" className="flex flex-wrap items-center gap-1.5" aria-label="Custom date range">
      <input type="hidden" name="report" value={report} />
      <input type="hidden" name="range" value="custom" />
      <label className="sr-only" htmlFor="range-from">From</label>
      <Input id="range-from" name="from" type="date" defaultValue={from} max={max} required className="h-9 w-[9.5rem] text-[12px]" />
      <span className="text-[12px] text-muted">to</span>
      <label className="sr-only" htmlFor="range-to">To</label>
      <Input id="range-to" name="to" type="date" defaultValue={to} max={max} required className="h-9 w-[9.5rem] text-[12px]" />
      <Button size="sm" type="submit">Apply</Button>
    </form>
  )
}
