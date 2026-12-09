'use client'
// components/marketing/visual/useReveal.ts — fade/slide an element in once as it scrolls into view. Elements already on
// screen, browsers without IntersectionObserver and visitors who prefer reduced motion are left exactly as rendered
// (nothing is hidden until the browser has confirmed it can reveal it).
import { useEffect, useState } from 'react'

export function useReveal<T extends HTMLElement>() {
  const [el, setEl] = useState<T | null>(null)
  const [state, setState] = useState<'idle' | 'armed' | 'in'>('idle')
  useEffect(() => {
    if (!el || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- arming must wait for the browser to confirm it can reveal (see header)
    setState('armed')
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setState('in'); io.disconnect() } }, { threshold: 0.15 })
    io.observe(el)
    return () => io.disconnect()
  }, [el])
  return [setEl, state === 'armed' ? 'mk-reveal' : state === 'in' ? 'mk-reveal mk-in' : ''] as const
}
