'use client'
// components/marketing/motion/InventoryCostBento.tsx — Section 5 entry point. The drawings, the 3D villa masterplan and the
// cost sheet live in visual/InventoryExplorer and load as their own chunk only when the section nears the viewport, so the
// landing page's first paint and script cost do not include them. A same-height skeleton reserves the space (no layout shift).
import dynamic from 'next/dynamic'
import { useEffect, useRef, useState } from 'react'

const InventoryExplorer = dynamic(() => import('@/components/marketing/visual/InventoryExplorer').then((m) => m.InventoryExplorer), {
  ssr: false,
  loading: () => <Skeleton />,
})

function Skeleton() {
  return <div aria-busy="true" aria-label="Loading the sample inventory preview" className="ceramic min-h-[520px] animate-pulse rounded-3xl lg:min-h-[470px]" />
}

export function InventoryCostBento() {
  const host = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = host.current
    if (!el || typeof IntersectionObserver === 'undefined') { setNear(true); return }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setNear(true); io.disconnect() } }, { rootMargin: '300px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return <div ref={host}>{near ? <InventoryExplorer /> : <Skeleton />}</div>
}
