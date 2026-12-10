// components/marketing/motion/ImportFlow.tsx — moving to RE: a spreadsheet's rows land as leads with their columns matched.
// Zero JS, CSS only. Sample names; illustration only.
import { ArrowRight, FileSpreadsheet } from 'lucide-react'

const ROWS: [string, string][] = [['Priya S.', 'Phone ✓'], ['Arjun M.', 'Budget ✓'], ['Neha K.', 'Source ✓']]

export function ImportFlow() {
  return (
    <figure className="mb-6" role="img" aria-label="Illustration: rows from your spreadsheet are matched to RE fields and appear as leads. Sample names.">
      <div className="grid items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
        <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-3">
          <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--foreground-subtle)]"><FileSpreadsheet className="size-3.5" aria-hidden="true" />Your sheet</p>
          {ROWS.map(([n], i) => (
            <div key={n} className="mk-float mb-1.5 rounded-md bg-[var(--surface-muted)] px-2 py-1 text-[12px]" style={{ animationDelay: `${i * 0.6}s` }}>{n}</div>
          ))}
        </div>
        <ArrowRight className="mx-auto size-5 text-[var(--brand)] max-sm:rotate-90" aria-hidden="true" />
        <div className="ceramic rounded-xl p-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--brand)]">In RE</p>
          {ROWS.map(([n, f], i) => (
            <div key={n} className="mk-slide mb-1.5 flex items-center justify-between rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[12px]" style={{ ['--mk-d' as string]: `${i * 0.5}s` }}>
              <span>{n}</span><span className="text-success">{f}</span>
            </div>
          ))}
        </div>
      </div>
      <figcaption className="sr-only">Illustration with sample names</figcaption>
    </figure>
  )
}
