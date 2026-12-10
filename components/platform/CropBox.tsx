'use client'
// components/platform/CropBox.tsx — staff drag a "layout area" rectangle over the plan, so Rio Vision Extract reads only
// the plots (not the title block, legend or margins). Values are fractions of the picture (0–1, y down). The same four
// numbers can be typed, for keyboard use and fine tuning. Nothing is sent until the extract is run.
import { useRef, useState } from 'react'
import { Button, Input } from '@/components/ui'

export interface CropValue { x: number; y: number; w: number; h: number }
const clamp = (v: number) => Math.min(1, Math.max(0, v))
const round = (v: number) => Math.round(v * 1000) / 1000

export function CropBox({ src, value, onChange }: { src: string; value: CropValue | null; onChange: (v: CropValue | null) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const at = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }
  }
  const shown: CropValue | null = drag
    ? { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) }
    : value
  const field = (label: string, key: keyof CropValue) => (
    <label className="flex flex-col gap-1 text-[12px] text-muted">
      {label}
      <Input type="number" min={0} max={100} step={0.5} inputMode="decimal" disabled={!value} className="w-24 tabular-nums"
        value={value ? round(value[key] * 100) : ''}
        onChange={(e) => {
          if (!value) return
          const n = Number(e.target.value)
          if (!Number.isFinite(n)) return
          const next = { ...value, [key]: clamp(n / 100) }
          next.w = Math.min(next.w, 1 - next.x); next.h = Math.min(next.h, 1 - next.y)
          onChange(next)
        }} />
    </label>
  )
  return (
    <div className="space-y-2">
      <div ref={ref} className="relative inline-block max-w-full touch-none select-none overflow-hidden rounded-md border border-default"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const p = at(e); setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }) }}
        onPointerMove={(e) => { if (drag) { const p = at(e); setDrag({ ...drag, x1: p.x, y1: p.y }) } }}
        onPointerUp={() => {
          if (!drag) return
          const w = Math.abs(drag.x1 - drag.x0), h = Math.abs(drag.y1 - drag.y0)
          onChange(w >= 0.05 && h >= 0.05 ? { x: round(Math.min(drag.x0, drag.x1)), y: round(Math.min(drag.y0, drag.y1)), w: round(w), h: round(h) } : null)
          setDrag(null)
        }}
        onPointerCancel={() => setDrag(null)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="The plan: drag a box around the plots only" draggable={false} className="block max-h-[60vh] w-auto max-w-full" />
        {shown && (
          <>
            <div className="pointer-events-none absolute inset-0 bg-foreground/30" style={{ clipPath: `polygon(0 0,100% 0,100% 100%,0 100%,0 0,${shown.x * 100}% ${shown.y * 100}%,${shown.x * 100}% ${(shown.y + shown.h) * 100}%,${(shown.x + shown.w) * 100}% ${(shown.y + shown.h) * 100}%,${(shown.x + shown.w) * 100}% ${shown.y * 100}%,${shown.x * 100}% ${shown.y * 100}%)` }} />
            <div className="pointer-events-none absolute border-2 border-brand" style={{ left: `${shown.x * 100}%`, top: `${shown.y * 100}%`, width: `${shown.w * 100}%`, height: `${shown.h * 100}%` }} />
          </>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        {field('Left %', 'x')}{field('Top %', 'y')}{field('Width %', 'w')}{field('Height %', 'h')}
        <Button variant="ghost" onClick={() => onChange(null)} disabled={!value}>Clear (let Rio find the plots)</Button>
      </div>
    </div>
  )
}

/** Four parcel corners (top-left, top-right, bottom-right, bottom-left) as fractions of the picture. */
export type CornerValue = [[number, number], [number, number], [number, number], [number, number]]
const CORNER_NAMES = ['Top-left', 'Top-right', 'Bottom-right', 'Bottom-left'] as const
export const DEFAULT_CORNERS: CornerValue = [[0.05, 0.05], [0.95, 0.05], [0.95, 0.95], [0.05, 0.95]]

/** Staff drag the four corners of the parcel on a photo taken at an angle; Rio straightens the picture to them before it
 *  traces anything. Each corner is a button: drag it, or focus it and nudge with the arrow keys (Shift for bigger steps). */
export function CornerBox({ src, value, onChange }: { src: string; value: CornerValue | null; onChange: (v: CornerValue | null) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<number | null>(null)
  const q = value ?? DEFAULT_CORNERS
  const move = (i: number, x: number, y: number) => {
    const next = q.map((p) => [...p]) as CornerValue
    next[i] = [round(clamp(x)), round(clamp(y))]
    onChange(next)
  }
  const at = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }
  return (
    <div className="space-y-2">
      <div ref={ref} className="relative inline-block max-w-full touch-none select-none overflow-hidden rounded-md border border-default"
        onPointerMove={(e) => { if (active !== null) { const p = at(e); move(active, p.x, p.y) } }}
        onPointerUp={() => setActive(null)} onPointerCancel={() => setActive(null)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="The plan: drag the four corners onto the corners of the layout" draggable={false} className="block max-h-[60vh] w-auto max-w-full" />
        <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <polygon points={q.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')} className="fill-brand/10 stroke-brand" strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
        </svg>
        {q.map(([x, y], i) => (
          <button key={i} type="button" aria-label={`${CORNER_NAMES[i]} corner, ${Math.round(x * 100)}% across, ${Math.round(y * 100)}% down`}
            className="absolute -ml-3 -mt-3 h-6 w-6 cursor-grab rounded-full border-2 border-brand bg-surface shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand active:cursor-grabbing"
            style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
            onPointerDown={(e) => { e.stopPropagation(); ref.current?.setPointerCapture(e.pointerId); setActive(i); if (!value) onChange(q) }}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 0.02 : 0.002
              const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
              if (!d) return
              e.preventDefault(); move(i, x + d[0], y + d[1])
            }} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[12px] text-muted">Put each dot on a corner of the layout (the outer road or boundary). Rio straightens the picture so that shape becomes a rectangle.</p>
        <Button variant="ghost" onClick={() => onChange(null)} disabled={!value}>Clear corners</Button>
      </div>
    </div>
  )
}
