'use client'
// components/gallery/FloorViewer.tsx — the cutaway floor viewer for one unit type: Ground / First / Terrace tabs, the
// floor's plan (phone-sized or full-size WebP by screen width, loaded only for the open tab) with room pins, and the
// Room Specifications panel. Read-only; the same component serves the team gallery and, later, the public tour.
import { useEffect, useState } from 'react'
import { LayoutGrid } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { GALLERY_LIMITS, pickAerial } from '@/lib/plots/gallery'
import { totalRoomArea } from '@/lib/plots/typology'

export interface ViewerRoom { id: string; name: string; dimensions: string | null; areaSqft: number | null; note: string | null; pin: { x: number; y: number } | null }
export interface ViewerFloor { id: string; label: string; plan: { desktop: string; mobile: string; width: number; height: number } | null; rooms: ViewerRoom[] }

export function FloorViewer({ name, floors }: { name: string; floors: ViewerFloor[] }) {
  const [floorId, setFloorId] = useState(floors[0]?.id ?? '')
  const [room, setRoom] = useState<string | null>(null)
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${GALLERY_LIMITS.mobileMaxWidth}px)`)
    const sync = () => setNarrow(mq.matches)
    sync(); mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])
  const floor = floors.find((f) => f.id === floorId) ?? floors[0]
  if (!floor) return null
  const src = floor.plan ? pickAerial(narrow ? 0 : 9999, floor.plan.desktop, floor.plan.mobile) : null
  const area = totalRoomArea(floor.rooms.map((r) => ({ area_sqft: r.areaSqft })))

  return (
    <section aria-label={`${name} floor plans`} className="surface-raised overflow-hidden rounded-xl border border-default bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-default px-4 py-3">
        <h3 className="text-[14px] font-semibold text-foreground">{name}</h3>
        <div role="tablist" aria-label="Floors" className="flex flex-wrap gap-1.5">
          {floors.map((f) => (
            <button key={f.id} role="tab" aria-selected={f.id === floor.id} type="button" onClick={() => { setFloorId(f.id); setRoom(null) }}
              className={cn('inline-flex min-h-9 items-center rounded-full border px-3.5 text-[13px] font-medium transition-colors duration-150',
                f.id === floor.id ? 'border-transparent bg-foreground text-background' : 'border-default bg-surface text-muted hover:text-foreground')}>
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-0 lg:grid-cols-[1fr_20rem]">
        <div className="relative bg-surface-hover p-3">
          {src && floor.plan ? (
            <div className="relative mx-auto w-full" style={{ aspectRatio: `${floor.plan.width} / ${floor.plan.height}`, maxHeight: '70vh' }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- signed private-storage URL, already sized WebP */}
              <img src={src} alt={`${name}, ${floor.label} floor plan`} width={floor.plan.width} height={floor.plan.height} loading="lazy" decoding="async" className="size-full object-contain" />
              {floor.rooms.filter((r) => r.pin).map((r, i) => (
                <button key={r.id} type="button" aria-label={`${r.name}${r.dimensions ? `, ${r.dimensions}` : ''}`} aria-pressed={room === r.id} onClick={() => setRoom(room === r.id ? null : r.id)}
                  style={{ left: `${r.pin!.x * 100}%`, top: `${r.pin!.y * 100}%` }}
                  className={cn('absolute flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 text-[12px] font-semibold tabular-nums shadow-md transition-transform duration-150',
                    room === r.id ? 'scale-110 border-transparent bg-brand text-inverse' : 'border-brand bg-surface text-brand')}>
                  {i + 1}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex min-h-48 flex-col items-center justify-center gap-2 text-center text-muted">
              <LayoutGrid aria-hidden className="size-8" />
              <p className="text-[13px]">No plan uploaded for the {floor.label.toLowerCase()} floor yet.</p>
            </div>
          )}
        </div>
        <aside aria-label="Room Specifications" className="border-t border-default p-4 lg:border-l lg:border-t-0">
          <h4 className="text-[12px] font-semibold uppercase tracking-wide text-muted">Room Specifications</h4>
          {floor.rooms.length ? (
            <ul className="mt-2 divide-y divide-[var(--border)]">
              {floor.rooms.map((r, i) => (
                <li key={r.id}>
                  <button type="button" onClick={() => setRoom(room === r.id ? null : r.id)} aria-pressed={room === r.id}
                    className={cn('flex w-full min-h-11 items-start gap-2.5 py-2 text-left transition-colors duration-150', room === r.id && 'text-brand')}>
                    <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-hover text-[11px] font-semibold tabular-nums text-muted">{i + 1}</span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium text-foreground">{r.name}</span>
                      <span className="block text-[12px] text-muted tabular-nums">{[r.dimensions, r.areaSqft ? `${r.areaSqft} sq ft` : null].filter(Boolean).join(' · ') || '—'}</span>
                      {room === r.id && r.note && <span className="mt-0.5 block text-[12px] text-muted">{r.note}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[13px] text-muted">Rooms for this floor have not been listed yet.</p>
          )}
          {area > 0 && <p className="mt-3 border-t border-default pt-2 text-[12px] text-muted tabular-nums">Listed rooms: {area} sq ft</p>}
        </aside>
      </div>
    </section>
  )
}
