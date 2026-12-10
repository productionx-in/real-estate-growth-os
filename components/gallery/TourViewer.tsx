'use client'
// components/gallery/TourViewer.tsx — the 360° tour: drag to look around, pinch or buttons to zoom, a scene strip to jump
// between rooms. Photo Sphere Viewer is imported on demand (never in the first page load); phones get the ≤2048 px copy;
// a tap (pointer moved < 6 px) shows or hides the scene strip so the picture can fill the screen.
import { useEffect, useRef, useState } from 'react'
import '@photo-sphere-viewer/core/index.css'
import { cn } from '@/lib/utils/cn'
import { GALLERY_LIMITS } from '@/lib/plots/gallery'
import { isTap } from '@/lib/plots/tour'

export interface TourViewerScene { id: string; name: string; desktop: string; mobile: string }
type PsvViewer = { setPanorama: (p: string, o?: { transition?: boolean }) => Promise<unknown>; destroy: () => void }

export function TourViewer({ scenes, className }: { scenes: TourViewerScene[]; className?: string }) {
  const host = useRef<HTMLDivElement>(null)
  const viewer = useRef<PsvViewer | null>(null)
  const down = useRef<{ x: number; y: number } | null>(null)
  const [active, setActive] = useState(0)
  const [strip, setStrip] = useState(true)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const src = (i: number) => (typeof window !== 'undefined' && window.innerWidth <= GALLERY_LIMITS.mobileMaxWidth ? scenes[i].mobile : scenes[i].desktop)

  useEffect(() => {
    let dead = false
    ;(async () => {
      try {
        const { Viewer } = await import('@photo-sphere-viewer/core')
        if (dead || !host.current || !scenes.length) return
        viewer.current = new Viewer({ container: host.current, panorama: src(0), navbar: ['zoom', 'fullscreen'], defaultZoomLvl: 30, loadingTxt: 'Loading 360° view…' }) as unknown as PsvViewer
        setState('ready')
      } catch { if (!dead) setState('failed') }
    })()
    return () => { dead = true; viewer.current?.destroy(); viewer.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- created once per mount; scene changes go through setPanorama
  }, [])

  function pick(i: number) {
    setActive(i)
    void viewer.current?.setPanorama(src(i), { transition: true }).catch(() => setState('failed'))
  }
  if (!scenes.length) return null

  return (
    <div className={cn('relative overflow-hidden rounded-xl border border-default bg-surface-muted', className)}>
      <div ref={host} role="img" aria-label={`360° view: ${scenes[active].name}. Drag to look around.`} className="h-[60vh] min-h-[320px] w-full touch-none"
        onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY } }}
        onPointerUp={(e) => { const d = down.current; down.current = null; if (d && isTap(e.clientX - d.x, e.clientY - d.y)) setStrip((v) => !v) }} />
      {state === 'failed' && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-[13px] text-muted">The 360° view could not be loaded. Please refresh and try again.</p>}
      {scenes.length > 1 && strip && (
        <div role="tablist" aria-label="Scenes" className="absolute inset-x-0 bottom-0 flex gap-2 overflow-x-auto bg-gradient-to-t from-black/60 to-transparent p-3 pt-8">
          {scenes.map((s, i) => (
            <button key={s.id} role="tab" type="button" aria-selected={i === active} onClick={() => pick(i)}
              className={cn('min-h-11 shrink-0 rounded-full px-4 text-[13px] font-medium backdrop-blur transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                i === active ? 'bg-white text-black' : 'bg-black/50 text-white hover:bg-black/70')}>{s.name}</button>
          ))}
        </div>
      )}
    </div>
  )
}
