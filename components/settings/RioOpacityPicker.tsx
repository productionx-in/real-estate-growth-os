'use client'
// components/settings/RioOpacityPicker.tsx — choose how visible Rio, the help bubble, is (lib/support/rio-prefs.ts).
import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils/cn'
import { RIO_OPACITY_CHOICES, readRioOpacity, saveRioOpacity } from '@/lib/support/rio-prefs'

export function RioOpacityPicker() {
  const [v, setV] = useState(100)
  useEffect(() => { setV(readRioOpacity()) }, [])
  return (
    <div role="radiogroup" aria-label="Rio visibility" className="flex flex-wrap gap-2">
      {RIO_OPACITY_CHOICES.map((c) => (
        <button key={c.value} type="button" role="radio" aria-checked={v === c.value} onClick={() => { setV(c.value); saveRioOpacity(c.value) }}
          className={cn('min-h-11 rounded-full border px-4 text-[13px] font-medium transition-colors',
            v === c.value ? 'border-brand bg-brand-light text-brand' : 'border-default bg-surface hover:bg-surface-hover')}>
          {c.label}
        </button>
      ))}
    </div>
  )
}
