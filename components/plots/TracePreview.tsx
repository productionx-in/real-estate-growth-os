// components/plots/TracePreview.tsx — a map draft's page with its plot outlines drawn over it, for checking: plots in
// the brand colour, flagged ones (no number, number used twice) in amber with a label. Display only.
import type { Pt } from '@/lib/plots/geometry'

export interface PreviewShape { label: string; points: Pt[]; flagged?: boolean; linked?: boolean }

export function TracePreview({ imageUrl, width, height, shapes, caption, overlay = true }: { imageUrl: string; width: number; height: number; shapes: PreviewShape[]; caption?: string
  /** false: the drawing alone, outlines hidden (to compare). */
  overlay?: boolean }) {
  const flagged = shapes.filter((s) => s.flagged).length
  return (
    <figure className="space-y-2">
      <div className="relative overflow-hidden rounded-xl border border-default bg-surface-hover" style={{ aspectRatio: `${width} / ${height}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL; not optimisable */}
        <img src={imageUrl} alt="Layout page" className="absolute inset-0 size-full object-contain" loading="lazy" decoding="async" />
        {overlay && <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
          {shapes.map((s, i) => (
            <polygon key={i} points={s.points.map(([x, y]) => `${x},${y}`).join(' ')} vectorEffect="non-scaling-stroke"
              className={s.flagged ? 'fill-warning/30 stroke-warning' : s.linked ? 'fill-success/15 stroke-success' : 'fill-brand/10 stroke-brand'} strokeWidth={1.5} />
          ))}
        </svg>}
      </div>
      <figcaption className="text-[12px] text-muted">
        {caption ?? `${shapes.length} plots`}{flagged ? ` · ${flagged} flagged in amber (no number, or a number used twice)` : ''}
      </figcaption>
    </figure>
  )
}
