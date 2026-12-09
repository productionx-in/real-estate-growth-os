'use client'
// components/gallery/GalleryViewer.tsx — the Virtual Sales Gallery's aerial viewer: the live Interactive Plot Map drawn
// over a 3D aerial (pan, zoom, pinch; translucent plot outlines coloured by live status) with a full-screen
// Presentation Mode for an iPad mirrored to a TV (hides the CRM chrome; Esc or the button exits). The mobile derivative
// (≤2048 px) is chosen by screen width. Plot taps use the map's 6 px tap-slop rule (lib/plots/gesture.ts).
import { useEffect, useRef, useState } from 'react'
import { Maximize2, Minimize2 } from 'lucide-react'
import { PlotMap, type PlotMapProps } from '@/components/plots/PlotMap'
import { Button } from '@/components/ui'
import { cn } from '@/lib/utils/cn'
import { GALLERY_LIMITS, pickAerial } from '@/lib/plots/gallery'

type Props = Omit<PlotMapProps, 'palette' | 'image'> & {
  image: { href: string; mobileHref?: string | null; width: number; height: number }
}

export function GalleryViewer({ image, ...map }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [presenting, setPresenting] = useState(false)
  const [narrow, setNarrow] = useState(false)

  useEffect(() => {
    const q = window.matchMedia(`(max-width: ${GALLERY_LIMITS.mobileMaxWidth}px)`)
    const on = () => setNarrow(q.matches)
    on(); q.addEventListener('change', on)
    return () => q.removeEventListener('change', on)
  }, [])
  // Native full screen where the browser has it (iPad Safari, desktop); otherwise a fixed full-viewport layer.
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setPresenting(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPresenting(false) }
    document.addEventListener('fullscreenchange', onChange); document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('fullscreenchange', onChange); document.removeEventListener('keydown', onKey) }
  }, [])
  async function toggle() {
    if (presenting) { setPresenting(false); if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined); return }
    setPresenting(true)
    await box.current?.requestFullscreen?.().catch(() => undefined)
  }

  const href = pickAerial(narrow ? GALLERY_LIMITS.mobileMaxWidth : GALLERY_LIMITS.mobileMaxWidth + 1, image.href, image.mobileHref ?? null)
  return (
    <div ref={box} data-presenting={presenting || undefined}
      className={cn('space-y-3', presenting && 'fixed inset-0 z-50 overflow-y-auto bg-surface p-3 sm:p-5')}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] text-muted">{presenting ? 'Presentation mode — Esc to exit.' : 'Drag to move, pinch or Ctrl + scroll to zoom, tap a plot for its details.'}</p>
        <Button size="sm" variant="secondary" onClick={() => void toggle()} aria-pressed={presenting}>
          {presenting ? <><Minimize2 aria-hidden /> Exit presentation</> : <><Maximize2 aria-hidden /> Presentation mode</>}
        </Button>
      </div>
      <PlotMap {...map} palette="gallery" image={{ href, width: image.width, height: image.height }} />
    </div>
  )
}
