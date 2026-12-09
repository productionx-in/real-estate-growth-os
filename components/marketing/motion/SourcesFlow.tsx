// components/marketing/motion/SourcesFlow.tsx — lead sources flowing into one queue, then out to an assigned rep, a
// reminder and a site visit. Pure SVG + CSS (stroke-dashoffset), no client JS. An illustration with sample names:
// sources that need the customer's own account are drawn dashed, matching the lists beside it (capability register).
const SRC: { label: string; setup: boolean }[] = [
  { label: 'Meta lead ads', setup: true }, { label: 'Google Ads', setup: true }, { label: '99acres', setup: true }, { label: 'MagicBricks', setup: true },
  { label: 'Housing.com', setup: true }, { label: 'Website form', setup: false }, { label: 'WhatsApp', setup: true },
]
const OUT = ['Assigned to a rep', 'Reminder set', 'Site visit booked']

export function SourcesFlow() {
  const ys = SRC.map((_, i) => 22 + i * 40)
  return (
    <figure className="mx-auto max-w-4xl">
      <svg viewBox="0 0 720 300" role="img" aria-label="Leads from Meta lead ads, Google Ads, property portals, your website form and WhatsApp flow into one lead queue, then are assigned to a salesperson, get a follow-up reminder and a site visit." className="h-auto w-full">
        {SRC.map((s, i) => (
          <g key={s.label}>
            <path d={`M150 ${ys[i]} C 235 ${ys[i]}, 235 150, 290 150`} fill="none" stroke="var(--brand)" strokeOpacity={s.setup ? 0.45 : 0.9} strokeWidth="1.6" className="mk-flow-line" style={{ animationDelay: `${i * 0.15}s` }} />
            <rect x="8" y={ys[i] - 15} width="142" height="30" rx="15" fill="var(--surface)" stroke="var(--border-strong)" strokeDasharray={s.setup ? '4 3' : undefined} />
            <text x="79" y={ys[i] + 4} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--foreground)">{s.label}</text>
          </g>
        ))}
        <g>
          <rect x="290" y="86" width="150" height="128" rx="16" fill="var(--surface)" stroke="var(--brand)" strokeWidth="1.5" />
          <text x="365" y="110" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--brand)">TODAY QUEUE</text>
          {[0, 1, 2].map((r) => (
            <g key={r} className="mk-slide" style={{ ['--mk-d' as string]: `${r * 0.6}s` }}>
              <rect x="302" y={120 + r * 28} width="126" height="22" rx="7" fill="var(--brand-light)" />
              <circle cx="316" cy={131 + r * 28} r="6" fill="var(--brand)" />
              <rect x="328" y={127 + r * 28} width={[70, 58, 64][r]} height="8" rx="4" fill="var(--foreground-subtle)" opacity="0.45" />
            </g>
          ))}
          <circle cx="440" cy="150" r="6" fill="var(--brand)" className="mk-pulse" />
        </g>
        {OUT.map((o, i) => {
          const y = 52 + i * 96
          return (
            <g key={o}>
              <path d={`M440 150 C 500 150, 500 ${y}, 548 ${y}`} fill="none" stroke="var(--brand)" strokeWidth="1.6" className="mk-flow-line" style={{ animationDelay: `${i * 0.3}s` }} />
              <rect x="548" y={y - 18} width="164" height="36" rx="12" fill="var(--surface)" stroke="var(--border-strong)" />
              <circle cx="568" cy={y} r="7" fill="var(--success)" opacity="0.85" />
              <text x="584" y={y + 4} fontSize="12" fontWeight="600" fill="var(--foreground)">{o}</text>
            </g>
          )
        })}
      </svg>
      <figcaption className="mt-2 text-center text-[12px] text-[var(--foreground-subtle)]">Illustration with sample names. Dashed sources connect with your own account.</figcaption>
    </figure>
  )
}
