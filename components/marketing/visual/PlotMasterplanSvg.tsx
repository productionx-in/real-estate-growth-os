// components/marketing/visual/PlotMasterplanSvg.tsx — a landscaped villa-plot masterplan: a 50 ft main road, a 30 ft cross
// road, a park roundabout at the junction, a park, angled corner plots and a size label on every plot. The selected plot
// gets its road frontage drawn in the brand colour. Each plot is a button. Illustration, not to scale.
import { useId, type KeyboardEvent } from 'react'
import { ft, frontage, isCorner, LABEL, plotPoints, plotSqYd, PLOTS, ROAD_BOTTOM, ROAD_TOP, type Plot, type St } from './inventory-data'

const FILL: Record<St, string> = { open: 'fill-success-bg stroke-success', hold: 'fill-warning-bg stroke-warning', booked: 'fill-danger-bg stroke-danger' }
const TREES: [number, number][] = [[478, 44], [506, 62], [530, 40], [492, 86], [524, 90], [474, 214], [500, 236], [530, 220], [486, 262], [520, 270], [540, 246]]
const ROUND_TREES: [number, number][] = [[272, 132], [296, 132], [284, 120], [272, 156], [296, 156], [284, 168], [264, 144], [304, 144]]

export function PlotMasterplanSvg({ selected, onPick, status }: { selected: string; onPick: (id: string) => void; status?: Record<string, St> }) {
  const uid = useId().replace(/:/g, '')
  const key = (id: string) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(id) } }
  const sel = PLOTS.find((p) => p.id === selected)
  const stOf = (p: Plot) => status?.[p.id] ?? p.st
  return (
    <svg viewBox="0 0 560 320" className="block h-auto w-full" role="group" aria-label="Villa plot masterplan: a 50 foot main road, a 30 foot cross road, a park roundabout and a park. Choose a plot to see its cost sheet.">
      <defs>
        <pattern id={`${uid}h`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" className="stroke-danger" strokeWidth="1.4" strokeOpacity="0.4" /></pattern>
      </defs>
      {/* ground, park and clubhouse */}
      <rect x="0" y="0" width="560" height="320" rx="6" className="fill-surface-muted" />
      <rect x="464" y="24" width="84" height="80" rx="6" className="fill-success-bg stroke-success" strokeOpacity="0.5" />
      <rect x="464" y="184" width="84" height="96" rx="6" className="fill-success-bg stroke-success" strokeOpacity="0.5" />
      <text x="506" y="108" textAnchor="middle" className="fill-success" fontSize="9" fontWeight="700" aria-hidden="true">Park</text>
      <text x="506" y="196" textAnchor="middle" className="fill-success" fontSize="9" fontWeight="700" aria-hidden="true">Park</text>
      {TREES.map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r={i % 3 === 0 ? 8 : 6} className="fill-success" fillOpacity="0.35" aria-hidden="true" />)}
      {/* roads: asphalt with a dashed centre line */}
      <rect x="0" y={ROAD_TOP} width="560" height={ROAD_BOTTOM - ROAD_TOP} className="fill-[var(--foreground-muted)]" fillOpacity="0.55" />
      <rect x="260" y="8" width="48" height="296" className="fill-[var(--foreground-muted)]" fillOpacity="0.55" />
      <line x1="0" y1="144" x2="78" y2="144" className="stroke-surface" strokeWidth="1.5" strokeDasharray="8 6" aria-hidden="true" />
      <line x1="184" y1="144" x2="236" y2="144" className="stroke-surface" strokeWidth="1.5" strokeDasharray="8 6" aria-hidden="true" />
      <line x1="332" y1="144" x2="368" y2="144" className="stroke-surface" strokeWidth="1.5" strokeDasharray="8 6" aria-hidden="true" />
      <line x1="474" y1="144" x2="560" y2="144" className="stroke-surface" strokeWidth="1.5" strokeDasharray="8 6" aria-hidden="true" />
      <line x1="284" y1="8" x2="284" y2="104" className="stroke-surface" strokeWidth="1.5" strokeDasharray="8 6" aria-hidden="true" />
      <line x1="284" y1="184" x2="284" y2="304" className="stroke-surface" strokeWidth="1.5" strokeDasharray="8 6" aria-hidden="true" />
      <text x="130" y="148" textAnchor="middle" className="fill-surface" fontSize="10" fontWeight="700" aria-hidden="true">50 ft main road</text>
      <text x="420" y="148" textAnchor="middle" className="fill-surface" fontSize="10" fontWeight="700" aria-hidden="true">50 ft main road</text>
      <text transform="translate(289 50) rotate(90)" className="fill-surface" fontSize="9" fontWeight="700" aria-hidden="true">30 ft road</text>
      <text transform="translate(289 214) rotate(90)" className="fill-surface" fontSize="9" fontWeight="700" aria-hidden="true">30 ft road</text>
      {/* park roundabout */}
      <circle cx="284" cy="144" r="36" className="fill-[var(--foreground-muted)]" fillOpacity="0.55" aria-hidden="true" />
      <circle cx="284" cy="144" r="26" className="fill-success-bg stroke-success" strokeOpacity="0.6" aria-hidden="true" />
      {ROUND_TREES.map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r="5" className="fill-success" fillOpacity="0.45" aria-hidden="true" />)}
      {/* plots */}
      {PLOTS.map((p) => {
        const on = p.id === selected, st = stOf(p), pts = plotPoints(p)
        return (
          <g key={p.id} role="button" tabIndex={0} aria-pressed={on} aria-label={`Plot ${p.id}, ${ft(p.w)} by ${ft(p.d)} feet, ${plotSqYd(p)} square yards${isCorner(p) ? ', corner plot' : ''}, ${LABEL[st]}`}
            onClick={() => onPick(p.id)} onKeyDown={key(p.id)} className="cursor-pointer outline-none [&:focus-visible>polygon:first-of-type]:stroke-[var(--brand)] [&:focus-visible>polygon:first-of-type]:stroke-[3]">
            <polygon points={pts} className={`${FILL[st]} ${on ? '!stroke-[var(--brand)]' : ''}`} strokeWidth={on ? 3 : 1.3} strokeLinejoin="round" />
            {st === 'booked' && <polygon points={pts} fill={`url(#${uid}h)`} pointerEvents="none" />}
            <text x={p.x + p.w / 2} y={p.y + p.d / 2 - 7} textAnchor="middle" className="fill-[var(--foreground)]" fontSize="12" fontWeight="700" pointerEvents="none">{p.id}</text>
            <text x={p.x + p.w / 2} y={p.y + p.d / 2 + 6} textAnchor="middle" className="fill-[var(--foreground-muted)]" fontSize="9" pointerEvents="none">{ft(p.w)}×{ft(p.d)} ft</text>
            <text x={p.x + p.w / 2} y={p.y + p.d / 2 + 17} textAnchor="middle" className="fill-[var(--foreground-muted)]" fontSize="9" pointerEvents="none">{plotSqYd(p)} Sq.Yds</text>
            <text x={p.x + p.w / 2} y={p.y + p.d / 2 + 29} textAnchor="middle" className="fill-[var(--foreground)]" fontSize="9" fontWeight="700" pointerEvents="none">{LABEL[st]}</text>
          </g>
        )
      })}
      {/* road frontage of the selected plot */}
      {sel && (() => {
        const [x1, x2, y] = frontage(sel)
        return (
          <g aria-hidden="true" pointerEvents="none">
            <line x1={x1} y1={y} x2={x2} y2={y} className="stroke-brand" strokeWidth="5" strokeLinecap="round" />
            {sel.cut && (sel.cut === 'br' || sel.cut === 'tr') && <line x1={sel.x + sel.w} y1={sel.cut === 'br' ? sel.y : sel.y + 14} x2={sel.x + sel.w} y2={sel.cut === 'br' ? sel.y + sel.d - 14 : sel.y + sel.d} className="stroke-brand" strokeWidth="5" strokeLinecap="round" />}
            {sel.cut && (sel.cut === 'bl' || sel.cut === 'tl') && <line x1={sel.x} y1={sel.cut === 'bl' ? sel.y : sel.y + 14} x2={sel.x} y2={sel.cut === 'bl' ? sel.y + sel.d - 14 : sel.y + sel.d} className="stroke-brand" strokeWidth="5" strokeLinecap="round" />}
          </g>
        )
      })()}
      {/* north arrow */}
      <g transform="translate(540 304)" aria-hidden="true"><path d="M0 -12 L5 4 L0 0 L-5 4 Z" className="fill-brand" /><text y="-15" textAnchor="middle" className="fill-[var(--foreground)]" fontSize="8" fontWeight="700">N</text></g>
    </svg>
  )
}
