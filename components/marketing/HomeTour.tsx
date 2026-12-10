'use client'
// components/marketing/HomeTour.tsx — the home page's product tour as one app window instead of four long sections: a tab
// rail (left on desktop, a scrolling row on phones) and one stage that swaps in place. Each tab's heading and sentence stay in
// the HTML for every visitor; only the active illustration is mounted, so hidden ones run no timers. #tour-<id> deep-links.
import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { cn } from '@/lib/utils/cn'

export interface HomeTourTab { id: string; label: string; icon: ReactNode; eyebrow: string; title: string; body: string; href?: { label: string; to: string }; node: ReactNode }

export function HomeTour({ tabs }: { tabs: HomeTourTab[] }) {
  const [id, setId] = useState(tabs[0].id)
  useEffect(() => {
    const fromHash = () => { const m = /^#tour-([a-z-]+)$/.exec(window.location.hash); if (m && tabs.some((t) => t.id === m[1])) setId(m[1]) }
    fromHash(); window.addEventListener('hashchange', fromHash); return () => window.removeEventListener('hashchange', fromHash)
  }, [tabs])
  const go = (t: string) => { setId(t); try { history.replaceState(null, '', `#tour-${t}`) } catch { /* the tab still changes */ } }
  return (
    <div className="overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)] shadow-lg">
      <div aria-hidden="true" className="flex items-center gap-1.5 border-b border-[var(--border)] bg-[var(--surface-muted)] px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-[var(--border-strong)]" /><span className="size-2.5 rounded-full bg-[var(--border-strong)]" /><span className="size-2.5 rounded-full bg-[var(--border-strong)]" />
        <span className="ml-3 truncate rounded-md bg-[var(--surface)] px-3 py-0.5 text-[11px] text-[var(--foreground-subtle)]">RE by PX · sample workspace</span>
      </div>
      <div className="grid lg:grid-cols-[210px_1fr]">
        <div role="tablist" aria-label="Product tour" aria-orientation="vertical" className="flex gap-1 overflow-x-auto border-b border-[var(--border)] p-2 lg:flex-col lg:overflow-visible lg:border-b-0 lg:border-r">
          {tabs.map((t, i) => {
            const on = t.id === id
            return (
              <button key={t.id} type="button" role="tab" id={`tour-tab-${t.id}`} aria-selected={on} aria-controls={`tour-${t.id}`} tabIndex={on ? 0 : -1} onClick={() => go(t.id)}
                onKeyDown={(e) => { const n = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? i - 1 : -1; if (n >= 0) { e.preventDefault(); const x = tabs[(n + tabs.length) % tabs.length]; go(x.id); document.getElementById(`tour-tab-${x.id}`)?.focus() } }}
                className={cn('flex min-h-11 shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[14px] font-semibold transition-colors', on ? 'bg-[var(--brand-light)] text-[var(--brand)]' : 'text-[var(--foreground-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]')}>
                <span aria-hidden="true" className="shrink-0 [&_svg]:size-4">{t.icon}</span>{t.label}
              </button>
            )
          })}
        </div>
        <div className="min-w-0 p-4 sm:p-6">
          {tabs.map((t) => {
            const on = t.id === id
            return (
              <div key={t.id} role="tabpanel" id={`tour-${t.id}`} aria-labelledby={`tour-tab-${t.id}`} hidden={!on}>
                <p className="text-[12px] font-semibold uppercase tracking-wider text-[var(--brand)]">{t.eyebrow}</p>
                <h3 className="mt-1 text-[22px] font-bold leading-tight tracking-tight sm:text-[26px]">{t.title}</h3>
                <p className="mt-2 max-w-2xl text-[14px] text-[var(--foreground-muted)] sm:text-[15px]">{t.body}</p>
                {t.href && <Link href={t.href.to} prefetch={false} className="mt-2 inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--brand)] hover:underline">{t.href.label} <ArrowRight className="size-3.5" aria-hidden="true" /></Link>}
                <div className="mk-screen mt-5 min-h-[420px]">{on ? t.node : null}</div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
