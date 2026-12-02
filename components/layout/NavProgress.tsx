'use client'
// components/layout/NavProgress.tsx — a thin bar at the top of the workspace the moment an internal link is clicked,
// finishing when the new page arrives, so a page that takes a second never looks like the click was missed.
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'

export function NavProgress() {
  const pathname = usePathname()
  // Started on a click; it belongs to the page it was started on, so arriving anywhere else finishes it.
  const [startedOn, setStartedOn] = useState<string | null>(null)
  const loading = startedOn !== null && startedOn === pathname

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return
      setStartedOn(window.location.pathname)
      // Never left running: a redirect back to the same page, or a very slow one, simply ends it.
      window.setTimeout(() => setStartedOn(null), 10000)
    }
    // Back/forward never shows the bar (and clears a pending one).
    const onPop = () => setStartedOn(null)
    document.addEventListener('click', onClick, true)
    window.addEventListener('popstate', onPop)
    return () => { document.removeEventListener('click', onClick, true); window.removeEventListener('popstate', onPop) }
  }, [])

  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[70] h-0.5 overflow-hidden">
      <div className={`h-full bg-brand transition-[width,opacity] ease-out ${loading ? 'w-4/5 opacity-100 duration-[2500ms]' : 'w-full opacity-0 duration-300'}`} />
    </div>
  )
}
