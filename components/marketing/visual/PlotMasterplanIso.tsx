// components/marketing/visual/PlotMasterplanIso.tsx — the villa-plot masterplan as an isometric 3D view, drawn in plain SVG
// (no GPU context, no library): the same roads, park and plots as the 2D plan, each plot a raised slab with side faces, and a small
// villa block on booked plots. Painter's order keeps nearer plots in front. Every plot is a button; status is shown by fill,
// a text label and the villa block, never colour alone. Illustration, not to scale.
import { useId, type KeyboardEvent } from 'react'
import { faceVisible, parsePoints } from './iso-geometry'
import { ft, isCorner, LABEL, plotPoints, plotSqYd, PLOTS, ROAD_BOTTOM, ROAD_TOP, type Plot, type St } from './inventory-data'

const FILL: Record<St, string> = { open: 'fill-success-bg stroke-success', hold: 'fill-warning-bg stroke-warning', booked: 'fill-danger-bg stroke-danger' }
const S = 0.62, OX = 0, OY = 6
const iso = (x: number, y: number, z = 0): [number, number] => [((x - y) * 0.866 * S) + OX, ((x + y) * 0.5 * S) - z + OY]
const pt = (a: [number, number]) => `${a[0].toFixed(1)},${a[1].toFixed(1)}`
const poly = (pts: [number, number][], z = 0) => pts.map(([x, y]) => pt(iso(x, y, z))).join(' ')
const rect = (x: number, y: number, w: number, h: number): [number, number][] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
const PLINTH = 9, VILLA = 26


export function PlotMasterplanIso({ selected, onPick, status }: { selected: string; onPick: (id: string) => void; status?: Record<string, St> }) {
  const uid = useId().replace(/:/g, '')
  const key = (id: string) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(id) } }
  const stOf = (p: Plot) => status?.[p.id] ?? p.st
  const ring: [number, number][] = Array.from({ length: 28 }, (_, i) => [284 + 36 * Math.cos((i / 28) * Math.PI * 2), 144 + 36 * Math.sin((i / 28) * Math.PI * 2)])
  const inner: [number, number][] = Array.from({ length: 28 }, (_, i) => [284 + 26 * Math.cos((i / 28) * Math.PI * 2), 144 + 26 * Math.sin((i / 28) * Math.PI * 2)])
  // nearer plots (larger x + y) paint last
  const ordered = [...PLOTS].sort((a, b) => (a.x + a.w / 2 + a.y + a.d / 2) - (b.x + b.w / 2 + b.y + b.d / 2))
  return (
    <svg viewBox="-190 -8 520 330" className="block h-auto w-full" role="group" aria-label="Villa plot masterplan in 3D: a 50 foot main road, a 30 foot cross road, a park roundabout and a park. Choose a plot to see its cost sheet.">
      <defs>
        <pattern id={`${uid}h`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" className="stroke-danger" strokeWidth="1.4" strokeOpacity="0.4" /></pattern>
      </defs>
      <polygon points={poly(rect(0, 0, 560, 320))} className="fill-surface-muted" aria-hidden="true" />
      <polygon points={poly(rect(464, 24, 84, 80))} className="fill-success-bg stroke-success" strokeOpacity="0.5" aria-hidden="true" />
      <polygon points={poly(rect(464, 184, 84, 96))} className="fill-success-bg stroke-success" strokeOpacity="0.5" aria-hidden="true" />
      <polygon points={poly(rect(0, ROAD_TOP, 560, ROAD_BOTTOM - ROAD_TOP))} className="fill-[var(--foreground-muted)]" fillOpacity="0.55" aria-hidden="true" />
      <polygon points={poly(rect(260, 8, 48, 296))} className="fill-[var(--foreground-muted)]" fillOpacity="0.55" aria-hidden="true" />
      <polygon points={poly(ring)} className="fill-[var(--foreground-muted)]" fillOpacity="0.55" aria-hidden="true" />
      <polygon points={poly(inner)} className="fill-success-bg stroke-success" strokeOpacity="0.6" aria-hidden="true" />
      {ordered.map((p) => {
        const on = p.id === selected, st = stOf(p), base = parsePoints(plotPoints(p))
        const top = poly(base, PLINTH)
        const [cx, cy] = iso(p.x + p.w / 2, p.y + p.d / 2, PLINTH + (st === 'booked' ? VILLA : 0))
        const inset = rect(p.x + p.w * 0.25, p.y + p.d * 0.25, p.w * 0.5, p.d * 0.5)
        return (
          <g key={p.id} role="button" tabIndex={0} aria-pressed={on} aria-label={`Plot ${p.id}, ${ft(p.w)} by ${ft(p.d)} feet, ${plotSqYd(p)} square yards${isCorner(p) ? ', corner plot' : ''}, ${LABEL[st]}`}
            onClick={() => onPick(p.id)} onKeyDown={key(p.id)} className="cursor-pointer outline-none [&:focus-visible>polygon:last-of-type]:stroke-[var(--brand)] [&:focus-visible>polygon:last-of-type]:stroke-[3]">
            {base.map((a, i) => { const b = base[(i + 1) % base.length]; return faceVisible(a, b) ? <polygon key={i} points={`${pt(iso(a[0], a[1]))} ${pt(iso(b[0], b[1]))} ${pt(iso(b[0], b[1], PLINTH))} ${pt(iso(a[0], a[1], PLINTH))}`} className={FILL[st]} strokeWidth="1" strokeLinejoin="round" style={{ filter: 'brightness(0.86)' }} /> : null })}
            <polygon points={top} className={`${FILL[st]} ${on ? '!stroke-[var(--brand)]' : ''}`} strokeWidth={on ? 3 : 1.3} strokeLinejoin="round" />
            {st === 'booked' && <polygon points={top} fill={`url(#${uid}h)`} pointerEvents="none" />}
            {st === 'booked' && (
              <g pointerEvents="none">
                <polygon points={poly(inset, PLINTH + VILLA)} className="fill-surface stroke-[var(--foreground-muted)]" strokeWidth="1" />
                {[[inset[1], inset[2]], [inset[2], inset[3]]].map(([a, b], i) => <polygon key={i} points={`${pt(iso(a[0], a[1], PLINTH))} ${pt(iso(b[0], b[1], PLINTH))} ${pt(iso(b[0], b[1], PLINTH + VILLA))} ${pt(iso(a[0], a[1], PLINTH + VILLA))}`} className="fill-surface-hover stroke-[var(--foreground-muted)]" strokeWidth="1" />)}
              </g>
            )}
            <text x={cx} y={cy - 2} textAnchor="middle" className="fill-[var(--foreground)]" fontSize="10" fontWeight="700" pointerEvents="none" paintOrder="stroke" stroke="var(--surface)" strokeWidth="2.5">{p.id}</text>
            <text x={cx} y={cy + 9} textAnchor="middle" className="fill-[var(--foreground)]" fontSize="8" fontWeight="700" pointerEvents="none" paintOrder="stroke" stroke="var(--surface)" strokeWidth="2.5">{LABEL[st]}</text>
          </g>
        )
      })}
      <g aria-hidden="true"><text x="-150" y="238" className="fill-[var(--foreground-muted)]" fontSize="9" fontWeight="700">50 ft main road</text><text x="196" y="268" className="fill-[var(--foreground-muted)]" fontSize="9" fontWeight="700">30 ft road</text></g>
    </svg>
  )
}
