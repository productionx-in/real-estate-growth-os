'use client'
// components/ui/help-hint.tsx — a small "?" that opens a short explanation. Keeps pages to a one-line subtitle;
// the longer text stays one tap away. Closes on Esc, outside tap and when focus leaves.
import * as React from 'react'
import { HelpCircle } from 'lucide-react'

export function HelpHint({ children, label = 'About this page' }: { children: React.ReactNode; label?: string }) {
  const [open, setOpen] = React.useState(false)
  const ref = React.useRef<HTMLSpanElement>(null)
  const id = React.useId()
  React.useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const onDown = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown) }
  }, [open])
  return (
    <span ref={ref} className="relative inline-flex align-middle">
      <button type="button" aria-label={label} aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}
        className="inline-flex size-6 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand">
        <HelpCircle aria-hidden className="size-4" />
      </button>
      {open && (
        <div id={id} role="note" className="anim-menu absolute left-0 top-7 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-lg border border-default bg-surface p-3 text-[12.5px] leading-relaxed text-muted shadow-lg">
          {children}
        </div>
      )}
    </span>
  )
}
