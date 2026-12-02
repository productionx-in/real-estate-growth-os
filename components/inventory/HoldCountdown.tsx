'use client'
// components/inventory/HoldCountdown.tsx — live "ends in 3h 20m" for a unit on hold (inventory_items.held_until).
// Amber under two hours (the hold owner has been alerted), red under 30 minutes. The server releases it on time.
import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils/cn'
import { holdLeft } from '@/lib/inventory/hold'

export function HoldCountdown({ until, className }: { until: string; className?: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])
  const { text, ms } = holdLeft(until, now)
  return (
    <span title={`Hold ends ${new Date(until).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`}
      className={cn('inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium tabular-nums', ms < 30 * 60_000 ? 'text-danger' : ms < 2 * 3_600_000 ? 'text-warning' : 'text-muted', className)}>
      ⏳ {text}
    </span>
  )
}
