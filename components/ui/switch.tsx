'use client'
// components/ui/switch.tsx — an on/off pill switch (role="switch"), for settings that take effect as a whole:
// "Show on website", "Public prices". Keyboard: Space/Enter toggles (native button). Tokens only.
import { cn } from '@/lib/utils/cn'

export function Switch({ checked, onChange, label, description, disabled, tone = 'brand', size = 'md', className }: {
  checked: boolean; onChange: (next: boolean) => void; label: string; description?: React.ReactNode; disabled?: boolean
  /** Colour when on. */
  tone?: 'brand' | 'success'; size?: 'sm' | 'md'; className?: string
}) {
  const track = size === 'sm' ? 'h-5 w-9' : 'h-6 w-11'
  const knob = size === 'sm' ? 'size-4 data-[on=true]:translate-x-4' : 'size-5 data-[on=true]:translate-x-5'
  return (
    <label className={cn('inline-flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px]', disabled && 'cursor-not-allowed opacity-60', className)}>
      <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cn('relative inline-flex shrink-0 items-center rounded-full border border-transparent p-0.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          track, checked ? (tone === 'success' ? 'bg-success' : 'bg-brand') : 'bg-strong')}>
        <span data-on={checked} className={cn('block rounded-full bg-surface shadow-sm transition-transform duration-150', knob)} />
      </button>
      <span className="min-w-0">
        <span className="font-medium text-foreground">{label}</span>
        {description && <span className="block text-[12px] text-muted">{description}</span>}
      </span>
    </label>
  )
}

/** A small segmented control (2–4 options), e.g. Annual | Monthly. */
export function Segmented<T extends string>({ value, options, onChange, label, disabled, className }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string; disabled?: boolean; className?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('inline-flex rounded-full border border-default bg-surface-hover p-0.5', className)}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} disabled={disabled} onClick={() => onChange(o.value)}
          className={cn('min-h-8 rounded-full px-3 text-[12px] font-semibold tabular-nums transition-colors duration-150 disabled:cursor-not-allowed',
            value === o.value ? 'bg-surface text-foreground shadow-sm' : 'text-muted hover:text-foreground')}>{o.label}</button>
      ))}
    </div>
  )
}
