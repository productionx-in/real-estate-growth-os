'use client'
// A read-only value with a one-click Copy button; confirms with "Copied" for two seconds.
import { useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from '@/components/ui'

export function CopyField({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  async function copy() {
    try { await navigator.clipboard.writeText(value) } catch { return }
    setDone(true)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setDone(false), 2000)
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-default bg-surface surface-raised px-3 py-2">
      <div className="min-w-0">
        <p className="text-[12px] text-muted">{label}</p>
        <code className="break-all text-[12px]">{value}</code>
      </div>
      <Button type="button" variant="secondary" size="sm" onClick={copy} aria-label={`Copy ${label}`}>
        {done ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
        <span aria-live="polite">{done ? 'Copied' : 'Copy'}</span>
      </Button>
    </div>
  )
}
