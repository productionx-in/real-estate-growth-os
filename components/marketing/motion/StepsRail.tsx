// components/marketing/motion/StepsRail.tsx — the "how it works" journey: one enquiry travelling a rail through four steps.
// Zero JS: the dot rides the path with CSS offset-path and stops for reduced motion. Illustration only.
const NODES = ['Enquiry', 'First call', 'Site visit', 'Booked']
const X = [60, 340, 660, 940]
const PATH = 'M60 30 L940 30'

export function StepsRail() {
  return (
    <figure className="mt-10 hidden md:block">
      <svg viewBox="0 0 1000 80" role="img" aria-label="Illustration: one enquiry moving from first contact through a call and a site visit to a booking." className="h-auto w-full">
        <path d={PATH} fill="none" stroke="#a5b4fc" strokeOpacity="0.45" strokeWidth="2" className="mk-flow-line" />
        <circle r="5" fill="#a5b4fc" className="mk-travel" style={{ ['--mk-path' as string]: `path("${PATH}")`, ['--mk-d' as string]: '0s' }} />
        {NODES.map((t, i) => (
          <g key={t}>
            <circle cx={X[i]} cy="30" r="10" fill="#1e2433" stroke="#a5b4fc" strokeWidth="2" />
            <text x={X[i]} y="68" textAnchor="middle" fontSize="13" fill="#cbd5e1">{t}</text>
          </g>
        ))}
      </svg>
    </figure>
  )
}
