'use client'
// components/marketing/ComparisonTable.tsx — RE next to a typical general-purpose CRM. Every row is in the page's HTML
// (search engines and answer engines read all of it); the rows past the first eight are hidden until "View all".
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { COMPARISON_ROWS, COMPARISON_VISIBLE } from '@/lib/marketing/comparison'

export function ComparisonTable() {
  const [all, setAll] = useState(false)
  return (
    <div>
      <div className="ceramic overflow-x-auto">
        <table className="data-table w-full min-w-[640px] text-left">
          <caption className="sr-only">RE compared with a typical general-purpose CRM, by task</caption>
          <thead>
            <tr className="border-b border-[var(--border)] text-[13px]">
              <th scope="col" className="px-4 py-3 font-semibold">For this job</th>
              <th scope="col" className="px-4 py-3 font-semibold text-[var(--brand)]">RE</th>
              <th scope="col" className="px-4 py-3 font-semibold text-[var(--foreground-muted)]">A typical general-purpose CRM</th>
            </tr>
          </thead>
          <tbody>
            {COMPARISON_ROWS.map((r, i) => (
              <tr key={r.topic} hidden={!all && i >= COMPARISON_VISIBLE} className="border-b border-[var(--border)] align-top last:border-0">
                <th scope="row" className="px-4 py-3.5 font-semibold">{r.topic}</th>
                <td className="px-4 py-3.5">{r.re}</td>
                <td className="px-4 py-3.5 text-[var(--foreground-muted)]">{r.generic}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[12px] text-[var(--foreground-subtle)]">The right-hand column describes what such tools usually need for the same job. Products differ; it names none.</p>
        {COMPARISON_ROWS.length > COMPARISON_VISIBLE && (
          <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--border-strong)] px-4 text-[14px] font-semibold text-[var(--brand)] hover:bg-[var(--surface-hover)]">
            {all ? 'Show fewer' : `View all ${COMPARISON_ROWS.length} comparisons`}<ChevronDown className={`size-4 transition-transform ${all ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  )
}
