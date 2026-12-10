// components/marketing/visual/FloorplateSvg.tsx — an architectural floor plate: four flats around a lift-and-stair core, a
// 6 ft corridor, balconies on the outer walls and a facing compass. Each flat is a button (mouse, touch and keyboard).
// Status is shown by fill, a hatch on booked flats and a text label, never by colour alone. Illustration, not to scale.
import { useId, type KeyboardEvent } from 'react'
import { LABEL, type Flat, type St } from './inventory-data'

const FILL: Record<St, string> = { open: 'fill-success-bg stroke-success', hold: 'fill-warning-bg stroke-warning', booked: 'fill-danger-bg stroke-danger' }
const RECT = { NW: [30, 40], NE: [280, 40], SW: [30, 158], SE: [280, 158] } as const
const W = 150, H = 100

export function FloorplateSvg({ flats, selected, onPick, floor }: { flats: Flat[]; selected: string; onPick: (id: string) => void; floor: number }) {
  const uid = useId().replace(/:/g, '')
  const key = (id: string) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(id) } }
  return (
    <svg viewBox="0 0 560 310" className="block h-auto w-full" role="group" aria-label={`Floor ${floor} plan, four flats around the lift and stair core. Choose a flat to see its cost sheet.`}>
      <defs>
        <pattern id={`${uid}h`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" className="stroke-danger" strokeWidth="1.4" strokeOpacity="0.4" /></pattern>
      </defs>
      {/* slab and corridor */}
      <rect x="30" y="40" width="400" height="218" rx="3" className="fill-surface stroke-[var(--foreground-muted)]" strokeWidth="2.5" />
      <rect x="30" y="140" width="400" height="18" className="fill-surface-hover" />
      <text x="105" y="152.5" textAnchor="middle" className="fill-[var(--foreground-muted)]" fontSize="9" fontWeight="600">Corridor · 6 ft</text>
      <text x="355" y="152.5" textAnchor="middle" className="fill-[var(--foreground-muted)]" fontSize="9" fontWeight="600">Corridor · 6 ft</text>
      {/* core: two lifts and a stair */}
      <rect x="180" y="40" width="100" height="218" className="fill-surface-muted stroke-[var(--foreground-muted)]" strokeWidth="1.5" />
      <rect x="190" y="52" width="38" height="38" className="fill-surface stroke-[var(--foreground-muted)]" /><path d="M190 52 L228 90 M228 52 L190 90" className="stroke-[var(--foreground-muted)]" strokeOpacity="0.5" />
      <rect x="232" y="52" width="38" height="38" className="fill-surface stroke-[var(--foreground-muted)]" /><path d="M232 52 L270 90 M270 52 L232 90" className="stroke-[var(--foreground-muted)]" strokeOpacity="0.5" />
      <text x="230" y="104" textAnchor="middle" className="fill-[var(--foreground-muted)]" fontSize="9" fontWeight="600">Lifts</text>
      <rect x="190" y="206" width="80" height="44" className="fill-surface stroke-[var(--foreground-muted)]" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <line key={i} x1={198 + i * 9} y1="206" x2={198 + i * 9} y2="250" className="stroke-[var(--foreground-muted)]" strokeOpacity="0.5" />)}
      <text x="230" y="200" textAnchor="middle" className="fill-[var(--foreground-muted)]" fontSize="9" fontWeight="600">Stair</text>
      {/* flats */}
      {flats.map((f) => {
        const [x, y] = RECT[f.pos]
        const north = f.pos === 'NW' || f.pos === 'NE'
        const on = f.id === selected
        const balc = { x: x + (f.pos === 'NW' || f.pos === 'SW' ? 14 : 62), y: north ? y - 20 : y + H, w: 74, h: 20 }
        const doorX = x + (f.pos === 'NW' || f.pos === 'SW' ? W - 34 : 14)
        return (
          <g key={f.id} role="button" tabIndex={0} aria-pressed={on} aria-label={`Flat ${f.id}, ${f.type}, ${f.sqft} square feet, faces ${f.facing}, ${LABEL[f.st]}`}
            onClick={() => onPick(f.id)} onKeyDown={key(f.id)} className="cursor-pointer outline-none [&:focus-visible>rect:first-of-type]:stroke-[var(--brand)] [&:focus-visible>rect:first-of-type]:stroke-[3]">
            <rect x={x} y={y} width={W} height={H} className={`${FILL[f.st]} transition-[stroke-width] ${on ? '!stroke-[var(--brand)]' : ''}`} strokeWidth={on ? 3.5 : 1.5} />
            {f.st === 'booked' && <rect x={x} y={y} width={W} height={H} fill={`url(#${uid}h)`} pointerEvents="none" />}
            {/* balcony on the outer wall */}
            <rect x={balc.x} y={balc.y} width={balc.w} height={balc.h} className={`${FILL[f.st]} opacity-80`} strokeWidth="1.2" strokeDasharray="4 2" />
            <text x={balc.x + balc.w / 2} y={balc.y + 13.5} textAnchor="middle" className="fill-[var(--foreground-muted)]" fontSize="8.5" fontWeight="600" pointerEvents="none">Balcony</text>
            {/* room partitions */}
            <path d={`M${x} ${y + 64} H${x + W} M${x + 78} ${y + 64} V${y + H}`} className="stroke-[var(--foreground-muted)]" strokeOpacity="0.45" fill="none" pointerEvents="none" />
            {/* entrance door onto the corridor */}
            <path d={north ? `M${doorX} ${y + H} v-14 a14 14 0 0 1 14 14` : `M${doorX} ${y} v14 a14 14 0 0 0 14 -14`} className="stroke-[var(--foreground-muted)]" fill="none" strokeOpacity="0.7" pointerEvents="none" />
            <text x={x + 12} y={y + (north ? 22 : 24)} className="fill-[var(--foreground)]" fontSize="13" fontWeight="700" pointerEvents="none">{f.id}</text>
            <text x={x + 12} y={y + (north ? 38 : 40)} className="fill-[var(--foreground-muted)]" fontSize="10.5" pointerEvents="none">{f.type} · {f.sqft.toLocaleString('en-IN')} sq ft</text>
            <text x={x + 12} y={y + (north ? 54 : 56)} className="fill-[var(--foreground)]" fontSize="10.5" fontWeight="700" pointerEvents="none">{LABEL[f.st]}</text>
          </g>
        )
      })}
      {/* facing compass */}
      <g transform="translate(497 70)" aria-hidden="true">
        <circle r="26" className="fill-surface stroke-[var(--foreground-muted)]" />
        <path d="M0 -20 L6 4 L0 0 L-6 4 Z" className="fill-brand" />
        <path d="M0 20 L6 -4 L0 0 L-6 -4 Z" className="fill-surface-hover stroke-[var(--foreground-muted)]" strokeWidth="0.8" />
        <text y="-29" textAnchor="middle" className="fill-[var(--foreground)]" fontSize="10" fontWeight="700">N</text>
      </g>
      <text x="497" y="116" textAnchor="middle" className="fill-[var(--foreground-muted)]" fontSize="9">Top of plan faces north</text>
    </svg>
  )
}
