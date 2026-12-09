'use client'
// A compact dropdown filter. The URL carries the choice, so views stay shareable and the back button works.
import { useRouter } from 'next/navigation'

export interface FilterOption { href: string; label: string; selected: boolean }

export function FilterSelect({ label, options }: { label: string; options: FilterOption[] }) {
  const router = useRouter()
  const current = options.find((o) => o.selected)?.href ?? options[0]?.href
  return (
    <label className="inline-flex items-center gap-2 text-[13px]">
      <span className="text-muted">{label}</span>
      <select value={current} onChange={(e) => router.push(e.target.value)}
        className="min-h-10 rounded-lg border border-default bg-surface px-3 text-[13px] font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
        {options.map((o) => <option key={o.href} value={o.href}>{o.label}</option>)}
      </select>
    </label>
  )
}
