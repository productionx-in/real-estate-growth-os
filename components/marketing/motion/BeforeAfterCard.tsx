// components/marketing/motion/BeforeAfterCard.tsx — "scattered tools" vs "one pipeline". CSS-only float/tilt; sample figures.
import { ArrowRight, FileSpreadsheet, MessageCircle, Phone, StickyNote } from 'lucide-react'

const MESS = [
  { Icon: MessageCircle, t: 'WhatsApp chats', tag: 'Unanswered', r: '-2deg' },
  { Icon: FileSpreadsheet, t: 'listings-final-v4.xlsx', tag: 'Out of date', r: '1.5deg' },
  { Icon: StickyNote, t: 'Builder contacts', tag: 'Who has what?', r: '-1deg' },
  { Icon: Phone, t: 'Call notes', tag: 'Not saved', r: '2deg' },
]
const PIPE: [string, string][] = [['Priya S.', 'Site visit'], ['Arjun M.', 'Negotiation'], ['Neha K.', 'New']]

export function BeforeAfterCard() {
  return (
    <div className="grid items-center gap-4 md:grid-cols-[1fr_auto_1fr]" role="img" aria-label="Before: leads, listings and contacts spread across WhatsApp, spreadsheets and notes. After: one pipeline with every lead, its stage and its next step.">
      <div className="rounded-2xl border border-dashed border-[var(--border-strong)] p-4">
        <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--foreground-subtle)]">Today</p>
        <ul className="space-y-2.5">
          {MESS.map(({ Icon, t, tag, r }, i) => (
            <li key={t} className="mk-float flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 shadow-sm" style={{ ['--mk-r' as string]: r, animationDelay: `${i * 0.7}s` }}>
              <Icon className="size-4 shrink-0 text-[var(--foreground-subtle)]" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{t}</span>
              <span className="shrink-0 rounded-full bg-danger-bg px-2 py-0.5 text-[11px] font-semibold text-danger">{tag}</span>
            </li>
          ))}
        </ul>
      </div>
      <span aria-hidden="true" className="mx-auto grid size-12 place-items-center rounded-full bg-[var(--brand)] text-white shadow-md"><ArrowRight className="size-5 max-md:rotate-90" /></span>
      <div className="ceramic rounded-2xl p-4">
        <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--brand)]">With RE</p>
        <ul className="space-y-2.5">
          {PIPE.map(([n, s], i) => (
            <li key={n} className="mk-slide flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2" style={{ ['--mk-d' as string]: `${i * 0.5}s` }}>
              <span className="grid size-7 place-items-center rounded-full bg-[var(--brand)] text-[11px] font-bold text-white">{n[0]}</span>
              <span className="flex-1 text-[13px] font-medium">{n}</span>
              <span className="rounded-full bg-[var(--brand-light)] px-2 py-0.5 text-[11px] font-semibold text-[var(--brand)]">{s}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[11px] text-[var(--foreground-subtle)]">Sample names.</p>
      </div>
    </div>
  )
}
