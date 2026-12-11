'use client'
// components/plots/AutoRefresh.tsx — re-reads the page's server data every `seconds` while the tab is visible, and at
// once when the tab comes back, so plot statuses follow the inventory without a reload. Nothing is refreshed while
// the tab is hidden.
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

export function AutoRefresh({ seconds = 120 }: { seconds?: number }) {
  const router = useRouter()
  useEffect(() => {
    let t: ReturnType<typeof setInterval> | null = null
    const stop = () => { if (t) { clearInterval(t); t = null } }
    const start = () => { stop(); t = setInterval(() => { if (document.visibilityState === 'visible') router.refresh() }, seconds * 1000) }
    if (!document.hidden) start()
    // Hidden tab: no timer. Back in view: refresh once, then on the interval again.
    const onVisible = () => { if (document.hidden) stop(); else { router.refresh(); start() } }
    document.addEventListener('visibilitychange', onVisible)
    return () => { stop(); document.removeEventListener('visibilitychange', onVisible) }
  }, [router, seconds])
  return null
}
