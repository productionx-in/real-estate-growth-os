// components/marketing/motion/PartnerReceipt.tsx — a channel partner shares a project link; when the buyer opens it the
// partner sees a timestamped receipt. The buyer needs no login. CSS-only; sample names and times.
import { Check, Link2 } from 'lucide-react'

export function PartnerReceipt() {
  return (
    <div className="ceramic mx-auto max-w-sm rounded-3xl p-5" role="img" aria-label="A channel partner shares a project link with a buyer. When the buyer opens it, the partner sees a timestamped receipt. The buyer does not need to log in.">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--brand)]">Partner link</p>
      <div className="mt-2 flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
        <Link2 className="size-4 shrink-0 text-[var(--foreground-subtle)]" aria-hidden="true" />
        <span className="truncate font-mono text-[12px]">…/p/your-project?cp=AB12</span>
      </div>
      <div className="mk-pop mt-3 flex items-center gap-3 rounded-xl bg-success-bg p-3" style={{ ['--mk-d' as string]: '1s' }}>
        <span className="grid size-8 place-items-center rounded-full bg-success text-white"><Check className="size-4" aria-hidden="true" /></span>
        <div><p className="text-[13px] font-semibold text-success">Buyer opened your link</p><p className="text-[12px] text-[var(--foreground-muted)]">Today, 10:42 AM · no login needed</p></div>
      </div>
      <p className="mt-3 text-[11px] text-[var(--foreground-subtle)]">Sample.</p>
    </div>
  )
}
