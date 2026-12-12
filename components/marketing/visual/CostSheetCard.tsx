// components/marketing/visual/CostSheetCard.tsx — the sample ₹ cost sheet shown beside the landing page drawings: the same
// shape as the product's (details, base price, charges, total). Pure and server-safe; figures come from inventory-data.
import { inr, LABEL, sheetTotal, type Sheet, type St } from './inventory-data'


export function CostSheetCard({ kind, id, st, sheet }: { kind: 'Flat' | 'Plot'; id: string; st: St; sheet: Sheet }) {
  return (
    <div key={`${kind}-${id}`} aria-live="polite" className="mk-slide-in h-fit rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--brand)]">Cost sheet · {kind} {id} · {LABEL[st]}</p>
      <dl className="mt-3 space-y-1.5 text-[13px]">
        {sheet.rows.map(([l, v]) => <div key={l} className="flex justify-between gap-3"><dt className="text-[var(--foreground-muted)]">{l}</dt><dd className="text-right">{v}</dd></div>)}
        <div className="flex justify-between border-t border-[var(--border)] pt-2"><dt className="text-[var(--foreground-muted)]">Base price</dt><dd className="tabular-nums">{inr(sheet.base)}</dd></div>
        {sheet.extras.map(([l, v]) => <div key={l} className="flex justify-between"><dt className="text-[var(--foreground-muted)]">{l}</dt><dd className="tabular-nums">{inr(v)}</dd></div>)}
        <div className="flex justify-between border-t border-[var(--border)] pt-2 text-[15px] font-bold"><dt>Total</dt><dd data-total className="tabular-nums">{inr(sheetTotal(sheet))}</dd></div>
      </dl>
      <p className="mt-3 text-[11px] text-[var(--foreground-subtle)]">Sample rates and figures. Your cost sheet uses your own rates and charges.</p>
    </div>
  )
}
