// components/partners/RegistrationReceipts.tsx — Partners → Registration links: every registration from a partner's
// link, newest first, with its receipt number and time. A conflict shows when the earlier credit was made, so a
// "who registered first" dispute is settled from the record. Server component; the page reads the rows.
import { EmptyState } from '@/components/ui/empty-state'
import { ClipboardList } from 'lucide-react'
import Link from 'next/link'
import { formatIst, type ClaimOutcome } from '@/lib/partners/registration'
import type { RegistrationReceipt } from '@/lib/dal/partner-settings'

const BADGE: Record<ClaimOutcome, { label: string; className: string }> = {
  credited: { label: 'Credited', className: 'bg-success-bg text-success' },
  already_yours: { label: 'Repeat, same partner', className: 'bg-info-bg text-info' },
  conflict: { label: 'Conflict: earlier credit kept', className: 'bg-warning-bg text-warning' },
}

export function RegistrationReceipts({ orgSlug, rows, days }: { orgSlug: string; rows: RegistrationReceipt[]; days: number }) {
  return (
    <section className="space-y-3" aria-labelledby="receipts-heading">
      <div>
        <h2 id="receipts-heading" className="text-[15px] font-semibold text-foreground">Recent registrations</h2>
        <p className="text-[13px] text-muted">Each one has a timestamped receipt the partner also sees. The first partner keeps a buyer for {days} days (<Link href={`/${orgSlug}/settings/sales`} className="font-medium text-brand hover:underline">change</Link>).</p>
      </div>
      <div className="surface-raised overflow-hidden rounded-2xl border border-default bg-surface">
        {rows.length === 0 ? (
          <EmptyState compact icon={ClipboardList} title="No registrations yet" description="Share a partner’s link and their registrations appear here." />
        ) : (
          <ul className="divide-y divide-default">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-foreground">
                    {r.leadId ? <Link href={`/${orgSlug}/leads/${r.leadId}`} className="hover:text-brand">{r.buyerName}</Link> : r.buyerName}
                    <span className="ml-2 text-[12px] font-normal text-subtle">phone ending {r.phoneLast4}</span>
                  </p>
                  <p className="mt-0.5 text-[12px] text-muted">{r.partner}{r.project ? ` · ${r.project}` : ''} · <span className="tabular">{formatIst(r.createdAt)}</span></p>
                  <p className="mt-0.5 text-[12px] text-subtle">
                    <span className="tabular">{r.receiptNumber}</span>
                    {r.outcome === 'credited' && r.lockedUntil && <> · credited until {formatIst(r.lockedUntil)}</>}
                    {r.outcome !== 'credited' && r.earlierCreditAt && <> · earlier credit {formatIst(r.earlierCreditAt)}</>}
                  </p>
                </div>
                <span className={`rounded px-2 py-0.5 text-[12px] font-medium ${BADGE[r.outcome].className}`}>{BADGE[r.outcome].label}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
