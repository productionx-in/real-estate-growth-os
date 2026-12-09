'use client'
// components/platform/NavProgress.tsx — a thin progress bar at the top of the console while a page loads. It starts when a
// same-site link is clicked and finishes when the address changes, so slow server pages never feel frozen.
import { useEffect, useRef, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

export function NavProgress() {
  const pathname = usePathname()
  const search = useSearchParams()
  const key = `${pathname}?${search?.toString() ?? ''}`
  const [width, setWidth] = useState(0)
  const [visible, setVisible] = useState(false)
  const creep = useRef<ReturnType<typeof setInterval> | null>(null)
  const fade = useRef<ReturnType<typeof setTimeout> | null>(null)
  const running = useRef(false)

  useEffect(() => {
    const stopCreep = () => { if (creep.current) { clearInterval(creep.current); creep.current = null } }
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin) return
      if (url.pathname === window.location.pathname && url.search === window.location.search) return
      stopCreep(); if (fade.current) clearTimeout(fade.current)
      running.current = true
      setVisible(true); setWidth(12)
      // Creeps towards 90% and waits there; it never reaches 100% until the page has actually arrived.
      creep.current = setInterval(() => setWidth((w) => (w < 90 ? w + (90 - w) * 0.12 : w)), 200)
    }
    document.addEventListener('click', onClick, true)
    return () => { document.removeEventListener('click', onClick, true); stopCreep() }
  }, [])

  // The address changed: the page has arrived. Deferred so the first render never flashes the bar.
  useEffect(() => {
    const t = setTimeout(() => {
      if (!running.current) return
      running.current = false
      if (creep.current) { clearInterval(creep.current); creep.current = null }
      setWidth(100)
      fade.current = setTimeout(() => { setVisible(false); setWidth(0) }, 250)
    }, 0)
    return () => { clearTimeout(t); if (fade.current) clearTimeout(fade.current) }
  }, [key])

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5">
      <div className="h-full bg-highlight transition-[width,opacity] duration-200 ease-out" style={{ width: `${width}%`, opacity: visible ? 1 : 0 }} />
    </div>
  )
}
