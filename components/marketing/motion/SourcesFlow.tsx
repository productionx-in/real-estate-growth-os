// components/marketing/motion/SourcesFlow.tsx — lead sources (with their real platform marks) flowing into one queue, then out to
// an assigned rep, a reminder and a site visit. Pure SVG + CSS, no client JS: dashes flow along the paths and small "lead" dots travel
// them (offset-path), all stopped under prefers-reduced-motion. An illustration with sample names: sources that need the customer's own
// account are drawn dashed, matching the lists beside it (capability register).
import { PLATFORMS, type Platform } from '@/components/brand/platforms'

const SRC: { label: string; p: Platform; setup: boolean }[] = [
  { label: 'Meta lead ads', setup: true, p: PLATFORMS.meta }, { label: 'Google Ads', setup: true, p: PLATFORMS.google },
  { label: '99acres', setup: true, p: PLATFORMS['99acres'] }, { label: 'MagicBricks', setup: true, p: PLATFORMS.magicbricks },
  { label: 'Housing.com', setup: true, p: PLATFORMS.housing }, { label: 'Website form', setup: false, p: PLATFORMS.website },
  { label: 'WhatsApp', setup: true, p: PLATFORMS.whatsapp },
]
// lucide glyphs (ISC), 24×24 stroke icons
const OUT: { label: string; d: string[] }[] = [
  { label: 'Assigned to a rep', d: ['M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', 'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'] },
  { label: 'Reminder set', d: ['M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.94 1.94 0 0 0 3.4 0'] },
  { label: 'Site visit booked', d: ['M8 2v4', 'M16 2v4', 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M3 10h18', 'm9 16 2 2 4-4'] },
]

function Mark({ p, cx, cy }: { p: Platform; cx: number; cy: number }) {
  if (p.path) return <path d={p.path} fill={p.colour} transform={`translate(${cx - 8} ${cy - 8}) scale(0.667)`} />
  if (p.id === 'website') return (
    <g transform={`translate(${cx - 8} ${cy - 8}) scale(0.667)`} fill="none" stroke={p.colour} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" /><path d="M2 12h20" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </g>
  )
  return <text x={cx} y={cy + 3.5} textAnchor="middle" fontSize={p.initials && p.initials.length > 1 ? 9 : 11} fontWeight="800" fill={p.colour}>{p.initials}</text>
}

export function SourcesFlow() {
  const ys = SRC.map((_, i) => 22 + i * 40)
  const inPath = (y: number) => `M150 ${y} C 235 ${y}, 235 150, 290 150`
  const outPath = (y: number) => `M440 150 C 500 150, 500 ${y}, 548 ${y}`
  return (
    <figure className="mx-auto max-w-4xl">
      <svg viewBox="0 0 720 300" role="img" aria-label="Leads from Meta lead ads, Google Ads, property portals, your website form and WhatsApp flow into one lead queue, then are assigned to a salesperson, get a follow-up reminder and a site visit." className="h-auto w-full">
        {SRC.map((s, i) => (
          <g key={s.label}>
            <path d={inPath(ys[i])} fill="none" stroke="var(--brand)" strokeOpacity={s.setup ? 0.4 : 0.85} strokeWidth="1.6" className="mk-flow-line" style={{ animationDelay: `${i * 0.15}s` }} />
            <circle r="3.5" fill="var(--brand)" className="mk-travel" style={{ ['--mk-path' as string]: `path("${inPath(ys[i])}")`, ['--mk-d' as string]: `${i * 0.55}s` }} />
            <rect x="8" y={ys[i] - 17} width="142" height="34" rx="17" fill="var(--surface)" stroke="var(--border-strong)" strokeDasharray={s.setup ? '4 3' : undefined} />
            <circle cx="27" cy={ys[i]} r="12" fill="var(--surface-muted)" />
            <Mark p={s.p} cx={27} cy={ys[i]} />
            <text x="46" y={ys[i] + 4} fontSize="12" fontWeight="600" fill="var(--foreground)">{s.label}</text>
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
            <g key={o.label}>
              <path d={outPath(y)} fill="none" stroke="var(--brand)" strokeWidth="1.6" className="mk-flow-line" style={{ animationDelay: `${i * 0.3}s` }} />
              <circle r="3.5" fill="var(--success)" className="mk-travel" style={{ ['--mk-path' as string]: `path("${outPath(y)}")`, ['--mk-d' as string]: `${1.4 + i * 0.7}s` }} />
              <rect x="548" y={y - 19} width="164" height="38" rx="13" fill="var(--surface)" stroke="var(--border-strong)" />
              <circle cx="570" cy={y} r="12" fill="var(--success-bg)" />
              <g transform={`translate(${570 - 7} ${y - 7}) scale(0.583)`} fill="none" stroke="var(--success)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                {o.d.map((d) => <path key={d} d={d} />)}
              </g>
              <text x="590" y={y + 4} fontSize="12" fontWeight="600" fill="var(--foreground)">{o.label}</text>
            </g>
          )
        })}
      </svg>
      <figcaption className="mt-2 text-center text-[12px] text-[var(--foreground-subtle)]">Illustration with sample names. Dashed sources connect with your own account.</figcaption>
    </figure>
  )
}
