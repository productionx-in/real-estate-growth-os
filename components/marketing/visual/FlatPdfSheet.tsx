// components/marketing/visual/FlatPdfSheet.tsx — the "Before": a flat 2D layout PDF. Same plots, no live status, nothing to
// tap, the price in a separate spreadsheet. Static SVG, no script. Illustration with sample wording.
import { ft, plotPoints, PLOTS, ROAD_BOTTOM, ROAD_TOP } from './inventory-data'

export function FlatPdfSheet() {
  return (
    <figure className="m-0" aria-label="Illustration: a flat layout PDF. Plots are outlines with numbers, status is not shown and prices live in a separate spreadsheet.">
      <div className="overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1.5 text-[11px] text-[var(--foreground-muted)]">
          <span className="truncate font-semibold">layout-final-v7.pdf</span><span className="shrink-0">Page 1 of 1</span>
        </div>
        <svg viewBox="0 0 560 320" className="block h-auto w-full" aria-hidden="true" focusable="false">
          <rect width="560" height="320" className="fill-surface" />
          <rect x="0" y={ROAD_TOP} width="560" height={ROAD_BOTTOM - ROAD_TOP} className="fill-surface-muted" />
          <rect x="260" y="8" width="48" height="296" className="fill-surface-muted" />
          {PLOTS.map((p) => (
            <g key={p.id}>
              <polygon points={plotPoints(p)} className="fill-surface stroke-[var(--foreground-subtle)]" strokeWidth="1" />
              <text x={p.x + p.w / 2} y={p.y + p.d / 2 - 2} textAnchor="middle" className="fill-[var(--foreground-muted)]" fontSize="11">{p.id}</text>
              <text x={p.x + p.w / 2} y={p.y + p.d / 2 + 11} textAnchor="middle" className="fill-[var(--foreground-subtle)]" fontSize="8">{ft(p.w)}×{ft(p.d)}</text>
            </g>
          ))}
          <text x="130" y="148" textAnchor="middle" className="fill-[var(--foreground-subtle)]" fontSize="9">50&apos; ROAD</text>
        </svg>
      </div>
      <figcaption className="mt-3 space-y-1.5 text-[13px] text-[var(--foreground-muted)]">
        <p>Is Plot P-15 still available? Check the sheet, then ask in the group.</p>
        <p>What does it cost with corner and park charges? Open <span className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 font-semibold">price-list-v12.xlsx</span>.</p>
      </figcaption>
    </figure>
  )
}
