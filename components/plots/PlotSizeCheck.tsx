// components/plots/PlotSizeCheck.tsx — the preview's plot sizes against the workspace's own inventory (20260145).
// Lists only plots that disagree: printed or measured area, dimensions, facing, road width, or no unit of that number.
// Areas show in square yards (the unit plotted layouts are sold in); the sheet's own unit is converted.
import type { SizeCheck } from '@/lib/plots/map-requests'

const ISSUE: Record<string, string> = {
  area: 'Area differs', measured: 'Drawn size differs', dims: 'Dimensions differ', facing: 'Facing differs', road: 'Road width differs', not_in_sheet: 'No unit with this number',
}
const yd = (sqft: number | null) => sqft ? (sqft / 9).toLocaleString('en-IN', { maximumFractionDigits: 1 }) : '—'

export function PlotSizeCheck({ sizes }: { sizes: SizeCheck }) {
  if (!sizes.checked) return null
  const bad = sizes.rows.length
  return (
    <details className="rounded-xl border border-default p-3 text-[13px]" open={bad > 0 && bad <= 20}>
      <summary className="cursor-pointer font-medium">
        Plot sizes vs your inventory: {sizes.ok} of {sizes.checked} agree{bad ? ` · ${bad} to check` : ''}
      </summary>
      {bad === 0 ? (
        <p className="mt-2 text-muted">Every numbered plot matches its unit in your inventory (area, facing and road width where both are known).</p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="data-table w-full min-w-[560px] text-left text-[12px]">
            <thead className="text-muted">
              <tr>
                <th scope="col" className="py-1 pr-2 font-medium">Plot</th>
                <th scope="col" className="py-1 pr-2 font-medium">Map (sq yd)</th>
                {sizes.scaled && <th scope="col" className="py-1 pr-2 font-medium">Drawn (sq yd)</th>}
                <th scope="col" className="py-1 pr-2 font-medium">Inventory (sq yd)</th>
                <th scope="col" className="py-1 pr-2 font-medium">Facing map / inventory</th>
                <th scope="col" className="py-1 font-medium">What to check</th>
              </tr>
            </thead>
            <tbody>
              {sizes.rows.map((r) => (
                <tr key={r.label} className="border-t border-default">
                  <td className="py-1 pr-2 font-medium">{r.label}{r.unitNumber && r.unitNumber !== r.label ? <span className="text-muted"> → {r.unitNumber}</span> : null}</td>
                  <td className="py-1 pr-2 tabular-nums">{yd(r.mapSqft)}</td>
                  {sizes.scaled && <td className="py-1 pr-2 tabular-nums">{yd(r.measuredSqft)}</td>}
                  <td className="py-1 pr-2 tabular-nums">{yd(r.sheetSqft)}</td>
                  <td className="py-1 pr-2">{r.mapFacing ?? '—'} / {r.sheetFacing ?? '—'}</td>
                  <td className="py-1 text-warning">{r.issues.map((i) => ISSUE[i] ?? i).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-muted">Fix the unit in Inventory if your sheet is wrong, or ask for changes if the map read it wrong. Differences up to 3% are ignored.</p>
        </div>
      )}
    </details>
  )
}
