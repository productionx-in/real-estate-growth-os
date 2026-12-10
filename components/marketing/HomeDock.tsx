'use client'
// components/marketing/HomeDock.tsx — an app-style dock for the long home page: a floating bar (a tab bar on phones) that shows
// where you are and jumps between the page's main areas, with the demo button always in reach. Anchors work without script;
// the script only marks the area in view. Hidden near the footer so it never covers it.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { cn } from '@/lib/utils/cn'

export interface DockItem { id: string; label: string }

export function HomeDock({ items }: { items: DockItem[] }) {
  const [active, setActive] = useState<string | null>(null)
  const [hide, setHide] = useState(false)
  useEffect(() => {
    const els = items.map((i) => document.getElementById(i.id)).filter((e): e is HTMLElement => !!e)
    const seen = new Map<string, number>()
    const io = new IntersectionObserver((es) => {
      for (const e of es) seen.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0)
      let best: string | null = null, top = 0
      for (const [k, v] of seen) if (v > top) { top = v; best = k }
      setActive(best)
    }, { rootMargin: '-35% 0px -45% 0px', threshold: [0, 0.01, 0.1, 0.5, 1] })
    els.forEach((e) => io.observe(e))
    const foot = document.querySelector('footer')
    const fo = foot ? new IntersectionObserver(([e]) => setHide(e.isIntersecting), { threshold: 0.05 }) : null
    if (foot && fo) fo.observe(foot)
    return () => { io.disconnect(); fo?.disconnect() }
  }, [items])
  return (
    <nav aria-label="On this page" className={cn('fixed inset-x-0 bottom-3 z-30 mx-auto flex w-[calc(100%-1.5rem)] max-w-xl max-sm:ml-3 max-sm:mr-auto max-sm:w-[calc(100%-5.5rem)] items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)]/95 p-1.5 shadow-lg backdrop-blur transition-[transform,opacity] duration-200 pb-[max(0.375rem,env(safe-area-inset-bottom))]', hide && 'pointer-events-none translate-y-6 opacity-0')}>
      <ul className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
        {items.map((i) => (
          <li key={i.id} className="shrink-0">
            <a href={`#${i.id}`} aria-current={active === i.id ? 'location' : undefined} className={cn('inline-flex min-h-10 items-center rounded-full px-3 text-[13px] font-semibold transition-colors', active === i.id ? 'bg-[var(--brand-light)] text-[var(--brand)]' : 'text-[var(--foreground-muted)] hover:text-[var(--foreground)]')}>{i.label}</a>
          </li>
        ))}
      </ul>
      <Link href="/demo" prefetch={false} className="inline-flex min-h-10 shrink-0 items-center rounded-full bg-[var(--brand)] px-3 text-[13px] font-semibold text-white sm:px-4 hover:bg-[var(--brand-hover)]"><span className="max-sm:hidden">Book a demo</span><span className="sm:hidden">Demo</span></Link>
    </nav>
  )
}
