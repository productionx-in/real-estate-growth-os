// components/marketing/motion/RioShowcase.tsx — the single Rio assistant on a dark blueprint canvas: a buyer message has its
// requirement highlighted, the details become pills and a 30-second rep brief, then a WhatsApp reply draft for the rep to
// review. Nothing is sent by itself — the card says so.
// CSS-only loop; sample data; reduced motion shows the finished frame.
import { Sparkles } from 'lucide-react'

const PILLS = ['3 BHK', 'Whitefield', '₹1.2 Cr', 'Weekend visit']

export function RioShowcase() {
  return (
    <div className="mk-grid-dark overflow-hidden rounded-3xl border border-white/10 p-5 sm:p-8 text-[#fff]" role="img"
      aria-label="Rio reads a buyer message asking for a 3 BHK in Whitefield around 1.2 crore with a weekend visit, pulls out those details, and prepares a 30-second brief for the rep and a WhatsApp reply draft to review.">
      <div className="grid gap-5 md:grid-cols-[1.1fr_auto_1fr] md:items-center">
        <div className="rounded-2xl bg-white/[0.06] p-4 ring-1 ring-white/10">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#a5b4fc]">Buyer message</p>
          <p className="mt-2 text-[14px] leading-relaxed text-[#e2e8f0]">
            Hi, looking for a <span className="mk-mark" style={{ ['--mk-d' as string]: '0.3s' }}>3 BHK</span> in <span className="mk-mark" style={{ ['--mk-d' as string]: '0.9s' }}>Whitefield</span>, budget around <span className="mk-mark" style={{ ['--mk-d' as string]: '1.5s' }}>₹1.2 Cr</span>. Can we visit <span className="mk-mark" style={{ ['--mk-d' as string]: '2.1s' }}>this weekend</span>?
          </p>
        </div>
        <span aria-hidden="true" className="relative mx-auto grid size-11 place-items-center rounded-full bg-[var(--brand)] shadow-lg"><Sparkles className="size-5" /><span className="absolute inset-0 -z-10 rounded-full bg-[var(--brand)] mk-pulse" /></span>
        <div className="space-y-3">
          <ul className="flex flex-wrap gap-2" aria-label="Details Rio pulled out">
            {PILLS.map((p, i) => <li key={p} className="mk-pop rounded-full bg-[rgb(99_102_241/0.25)] px-3 py-1 text-[12px] font-semibold text-[#c7d2fe] ring-1 ring-[rgb(165_180_252/0.4)]" style={{ ['--mk-d' as string]: `${0.6 + i * 0.5}s` }}>{p}</li>)}
          </ul>
          <div className="mk-pop rounded-2xl bg-white/[0.08] p-3.5 ring-1 ring-white/15" style={{ ['--mk-d' as string]: '2.4s' }}>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#a5b4fc]">Rep brief · 30 seconds</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[#e2e8f0]">Wants a 3 BHK in Whitefield around ₹1.2 Cr. Asked for a weekend visit. Suggest two matching units and offer Saturday.</p>
          </div>
          <div className="mk-pop rounded-2xl bg-white p-3.5 text-[#0f172a] shadow-xl" style={{ ['--mk-d' as string]: '3.2s' }}>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--brand)]">WhatsApp reply draft · for the rep to review</p>
            <p className="mt-1.5 text-[13px] leading-relaxed">Hi! Happy to help with 3 BHK options in Whitefield. I can arrange a site visit this weekend. Which day suits you?</p>
          </div>
        </div>
      </div>
      <p className="mt-4 text-[11px] text-[#94a3b8]">Illustration with sample data. The rep reviews the draft and sends it; nothing is sent automatically.</p>
    </div>
  )
}
