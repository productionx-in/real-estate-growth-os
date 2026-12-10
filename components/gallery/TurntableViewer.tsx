'use client'
// components/gallery/TurntableViewer.tsx — a 24-36 frame turn-around of a unit type: drag (or swipe) to spin, arrow keys
// and a slider for keyboard and screen-reader users, an optional auto-spin that never starts by itself and stays off for
// visitors who prefer reduced motion. Frames load as the viewer scrolls near; the first frame is the poster.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Pause, Play, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui'
import { frameAfterDrag, wrapFrame } from '@/lib/plots/typology'

export function TurntableViewer({ name, frames, width, height }: { name: string; frames: string[]; width?: number; height?: number }) {
  const count = frames.length
  const [i, setI] = useState(0)
  const [spin, setSpin] = useState(false)
  const [near, setNear] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; frame: number } | null>(null)
  const canSpin = useSyncExternalStore(() => () => {}, () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches, () => false)

  useEffect(() => {
    const el = box.current
    if (!el || typeof IntersectionObserver === 'undefined') { setNear(true); return }
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setNear(true); io.disconnect() } }, { rootMargin: '300px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  // Preload the rest once the viewer is near, so dragging never waits on the network.
  useEffect(() => {
    if (!near) return
    for (const src of frames) { const im = new Image(); im.decoding = 'async'; im.src = src }
  }, [near, frames])
  useEffect(() => {
    if (!spin) return
    const t = setInterval(() => setI((f) => wrapFrame(f + 1, count)), 90)
    return () => clearInterval(t)
  }, [spin, count])

  if (count === 0) return null
  return (
    <section aria-label={`${name} 360° view`} className="surface-raised overflow-hidden rounded-xl border border-default bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-default px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-foreground"><RotateCw aria-hidden className="size-4 text-brand" />{name} · 360°</h3>
        {canSpin && (
          <Button size="sm" variant="secondary" aria-pressed={spin} onClick={() => setSpin((s) => !s)}>
            {spin ? <><Pause aria-hidden /> Stop</> : <><Play aria-hidden /> Auto-spin</>}
          </Button>
        )}
      </div>
      <div ref={box} className="bg-surface-hover p-3">
        <div
          role="img" aria-label={`${name}, frame ${i + 1} of ${count}. Drag left or right to turn it.`} tabIndex={0}
          className="relative mx-auto w-full max-w-3xl cursor-grab touch-pan-y select-none active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          style={width && height ? { aspectRatio: `${width} / ${height}` } : undefined}
          onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, frame: i }; setSpin(false) }}
          onPointerMove={(e) => { const d = drag.current; if (d) setI(frameAfterDrag(d.frame, e.clientX - d.x, e.currentTarget.getBoundingClientRect().width, count)) }}
          onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
          onKeyDown={(e) => { if (e.key === 'ArrowLeft') { e.preventDefault(); setSpin(false); setI((f) => wrapFrame(f - 1, count)) } else if (e.key === 'ArrowRight') { e.preventDefault(); setSpin(false); setI((f) => wrapFrame(f + 1, count)) } }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- signed private-storage frame, already sized WebP */}
          <img src={frames[i]} alt="" draggable={false} decoding="async" className="size-full object-contain" />
        </div>
        <label className="mx-auto mt-3 flex max-w-3xl items-center gap-3 text-[12px] text-muted">
          <span className="shrink-0">Turn</span>
          <input type="range" min={0} max={count - 1} value={i} onChange={(e) => { setSpin(false); setI(Number(e.target.value)) }} className="min-h-6 w-full accent-[var(--brand)]" aria-valuetext={`Frame ${i + 1} of ${count}`} />
          <span className="w-14 shrink-0 text-right tabular-nums">{i + 1} / {count}</span>
        </label>
      </div>
    </section>
  )
}
