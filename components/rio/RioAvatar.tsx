'use client'
// components/rio/RioAvatar.tsx — Rio, drawn: a soft, friendly purple bird with a white face, a slim cyan headset and an RE
// badge on the chest (no antenna, so it never fights the launcher's notification dot). One original SVG; every expression is the `data-rio` attribute and CSS in app/globals.css ("rio-"),
// so there is no image to load and no animation library. Colours come from the --rio-* tokens.
//   * `expression` is any of lib/rio/expression.ts. `avatar` is the compact, still identity (head only, no loops).
//   * `variant="head"` crops to the head for small placements; "full" shows the whole bird.
//   * It blinks on its own while awake, and stops for people who prefer reduced motion (the global rule) and while the
//     tab is hidden (`paused`, from the provider).
import { useEffect, useId, useRef } from 'react'
import { BLINK_MS, canBlink, isDoubleBlink, nextBlinkDelay, type RioExpressionName } from '@/lib/rio/expression'

export interface RioAvatarProps {
  expression?: RioExpressionName
  variant?: 'full' | 'head'
  className?: string
  /** An accessible name. Without it the drawing is decorative (aria-hidden). */
  title?: string
  /** Stop the loops (a hidden tab). */
  paused?: boolean
  /** No blinking and no loops, whatever the expression. */
  still?: boolean
}

const FULL_BOX = '0 0 160 186'
const HEAD_BOX = '16 0 128 120'

export function RioAvatar({ expression = 'idle', variant = 'full', className, title, paused = false, still = false }: RioAvatarProps) {
  const uid = useId().replace(/:/g, '')
  const ref = useRef<SVGSVGElement>(null)
  const isAvatar = expression === 'avatar'
  const face = isAvatar || expression === 'blink' ? 'idle' : expression
  const frozen = still || isAvatar
  const box = variant === 'head' || isAvatar ? HEAD_BOX : FULL_BOX

  // Blink: a short frame swap on the SVG's own attribute (no React state, so no re-render every few seconds).
  useEffect(() => {
    const el = ref.current
    if (!el || frozen || paused || !canBlink(face)) { el?.removeAttribute('data-blink'); return }
    let t: ReturnType<typeof setTimeout>
    let alive = true
    const blinkOnce = (then: () => void) => {
      el.setAttribute('data-blink', 'true')
      t = setTimeout(() => { el.removeAttribute('data-blink'); then() }, BLINK_MS)
    }
    const schedule = () => {
      t = setTimeout(() => {
        if (!alive) return
        const dbl = isDoubleBlink(Math.random())
        blinkOnce(() => { if (!alive) return; if (dbl) t = setTimeout(() => blinkOnce(schedule), 160); else schedule() })
      }, nextBlinkDelay(Math.random()))
    }
    schedule()
    return () => { alive = false; clearTimeout(t); el.removeAttribute('data-blink') }
  }, [face, frozen, paused])

  const eye = (cx: number, cy: number, side: 'l' | 'r') => (
    <g transform={`translate(${cx} ${cy})`} key={side}>
      <g className="rio-eye">
        <circle r="15" fill={`url(#i${uid})`} />
        <circle r="12.2" fill="var(--rio-eye)" />
        <g className="rio-pupil">
          <circle cx="4.6" cy="-5" r="4.6" fill="#fff" />
          <circle cx="-4.8" cy="5" r="2.1" fill="#fff" opacity="0.85" />
        </g>
      </g>
      <path className="rio-eye-happy" d="M-11 3.5 Q0 -11 11 3.5" fill="none" stroke="var(--rio-eye)" strokeWidth="4" strokeLinecap="round" />
      <path className="rio-eye-closed" d="M-11 0 Q0 7 11 0" fill="none" stroke="var(--rio-eye)" strokeWidth="4" strokeLinecap="round" />
      <g transform="translate(0 -22)">
        <path className={`rio-brow rio-brow-${side}`} d={side === 'l' ? 'M-10 3 Q-2 -6 10 -1' : 'M-10 -1 Q2 -6 10 3'} fill="none" stroke="var(--rio-body-deep)" strokeWidth="3.6" strokeLinecap="round" />
      </g>
    </g>
  )

  // One wing, drawn for the left side: it hangs softly at the body with a scalloped feather tip. The right wing is its mirror.
  const wing = (
    <>
      <path d="M56 126C40 126 26 138 25 154C25 160 27 164 30 167C31 159 35 149 44 141Z" fill={`url(#c${uid})`} opacity="0.9" />
      <path d="M58 124C44 121 32 131 30 146C29 154 31 161 35 166C37 169 40 166 41 163C42 168 47 168 48 163C50 166 54 163 54 158C58 148 60 136 58 124Z" fill={`url(#w${uid})`} />
      <path d="M38 142C35 150 36 157 39 161" fill="none" stroke="var(--rio-cyan)" strokeWidth="2.4" strokeLinecap="round" opacity="0.8" />
      <ellipse cx="44" cy="134" rx="5" ry="2.6" fill="#fff" opacity="0.22" transform="rotate(-30 44 134)" />
    </>
  )
  const cup = (x: number) => (
    <g key={x}>
      <rect x={x - 9} y="58" width="18" height="34" rx="9" fill={`url(#h${uid})`} />
      <rect x={x - 4.4} y="65" width="8.8" height="20" rx="4.4" fill="var(--rio-cyan)" opacity="0.18" />
      <rect x={x - 4.4} y="65" width="8.8" height="20" rx="4.4" fill="none" stroke="var(--rio-cyan)" strokeWidth="2.6" />
    </g>
  )
  const foot = (x: number) => (
    <g key={x} fill={`url(#k${uid})`}>
      <ellipse cx={x} cy="176" rx="12" ry="5" />
      <circle cx={x - 8.5} cy="178.4" r="4.4" /><circle cx={x} cy="180.2" r="4.6" /><circle cx={x + 8.5} cy="178.4" r="4.4" />
    </g>
  )

  return (
    <svg ref={ref} viewBox={box} className={`rio ${className ?? ''}`} data-rio={face} data-static={frozen || undefined} data-crop={box === HEAD_BOX || undefined} data-paused={paused || undefined}
      role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false">
      <defs>
        <radialGradient id={`b${uid}`} cx="0.36" cy="0.26" r="0.85">
          <stop offset="0" stopColor="var(--rio-body-light)" /><stop offset="0.55" stopColor="var(--rio-body)" /><stop offset="1" stopColor="var(--rio-body-deep)" />
        </radialGradient>
        <linearGradient id={`w${uid}`} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="var(--rio-body-light)" /><stop offset="1" stopColor="var(--rio-body-deep)" />
        </linearGradient>
        <radialGradient id={`f${uid}`} cx="0.5" cy="0.38" r="0.7">
          <stop offset="0" stopColor="#fff" /><stop offset="0.7" stopColor="var(--rio-face)" /><stop offset="1" stopColor="var(--rio-face-shade)" />
        </radialGradient>
        <radialGradient id={`i${uid}`} cx="0.5" cy="0.78" r="0.75">
          <stop offset="0" stopColor="var(--rio-cyan-soft)" /><stop offset="0.6" stopColor="var(--rio-cyan)" /><stop offset="1" stopColor="var(--rio-cyan-deep)" />
        </radialGradient>
        <linearGradient id={`k${uid}`} x1="0.3" y1="0" x2="0.7" y2="1">
          <stop offset="0" stopColor="var(--rio-beak-light)" /><stop offset="0.5" stopColor="var(--rio-beak)" /><stop offset="1" stopColor="var(--rio-beak-dark)" />
        </linearGradient>
        <linearGradient id={`c${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--rio-cyan-soft)" /><stop offset="1" stopColor="var(--rio-cyan)" />
        </linearGradient>
        <linearGradient id={`h${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--rio-headset-light)" /><stop offset="1" stopColor="var(--rio-headset)" />
        </linearGradient>
        <radialGradient id={`s${uid}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="var(--rio-body-deep)" stopOpacity="0.55" /><stop offset="1" stopColor="var(--rio-body-deep)" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`r${uid}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="var(--rio-blush)" stopOpacity="0.95" /><stop offset="1" stopColor="var(--rio-blush)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g className="rio-float">
        {/* thought dots, sleep z's and sparkles: only some expressions show them */}
        <g className="rio-thought" fill="var(--rio-cyan)"><circle cx="30" cy="32" r="2.4" /><circle cx="21" cy="21" r="3.2" /><circle cx="11" cy="8" r="4.2" /></g>
        <g className="rio-zzz" fill="var(--rio-cyan)" fontWeight="800" fontFamily="inherit"><text x="122" y="26" fontSize="13">z</text><text x="134" y="12" fontSize="10">z</text></g>
        <g className="rio-sparkles" fill="var(--rio-cyan)">
          <path d="M22 44l2.4 6.2 6.2 2.4-6.2 2.4L22 61l-2.4-6-6.2-2.4 6.2-2.4z" />
          <path d="M140 60l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" />
          <path d="M32 112l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="var(--rio-beak)" />
          <path d="M132 108l2.4 6.2 6.2 2.4-6.2 2.4-2.4 6-2.4-6-6.2-2.4 6.2-2.4z" fill="var(--rio-beak)" />
        </g>

        {/* feet (rounded toes) and one smooth egg-shaped body: no collar seam, the head simply rests on it */}
        {foot(66)}{foot(94)}
        <g className="rio-torso">
          <path d="M80 104C58 104 45 121 44 142C43 162 58 176 80 176C102 176 117 162 116 142C115 121 102 104 80 104Z" fill={`url(#b${uid})`} />
          <ellipse cx="80" cy="150" rx="25" ry="23" fill={`url(#f${uid})`} />
          <rect x="66" y="137" width="28" height="22" rx="8" fill="var(--rio-badge)" />
          <text x="80" y="153" textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--rio-badge-text)" fontFamily="inherit">RE</text>
          <path d="M57 134C54 146 56 158 63 166M103 134C106 146 104 158 97 166" fill="none" stroke="var(--rio-cyan)" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
          <text x="80" y="170" textAnchor="middle" fontSize="6.4" fontWeight="700" fill="var(--rio-badge)" fontFamily="inherit">by PX</text>
          <ellipse cx="62" cy="126" rx="9" ry="5" fill="#fff" opacity="0.14" transform="rotate(-28 62 126)" />
        </g>

        {/* wings: tucked softly at the sides (the right one waves, the left one presents) */}
        <g className="rio-wing-l">{wing}</g>
        <g className="rio-wing-r"><g transform="translate(160 0) scale(-1 1)">{wing}</g></g>

        {/* head: crest, slim headset, face */}
        <g className="rio-head">
          {cup(28)}{cup(132)}
          <ellipse cx="80" cy="116" rx="34" ry="6" fill={`url(#s${uid})`} />
          <ellipse cx="80" cy="72" rx="50" ry="44" fill={`url(#b${uid})`} />
          <path d="M34 68C34 36 126 36 126 68" fill="none" stroke="var(--rio-headset)" strokeWidth="2.2" strokeLinecap="round" opacity="0.45" />
          <ellipse cx="62" cy="27" rx="11" ry="15" fill="var(--rio-body-deep)" transform="rotate(-14 62 27)" />
          <path d="M64 40C55 16 76 -1 104 5C92 12 88 26 92 40Z" fill={`url(#b${uid})`} />
          <path d="M76 38C77 22 90 12 108 11C97 17 93 27 93 39Z" fill={`url(#c${uid})`} />
          <ellipse cx="76" cy="14" rx="7" ry="2.6" fill="#fff" opacity="0.3" transform="rotate(-24 74 17)" />
          <ellipse cx="58" cy="44" rx="17" ry="7" fill="#fff" opacity="0.16" transform="rotate(-22 58 44)" />
          <path d="M37 78C37 50 58 44 80 55C102 44 123 50 123 78C123 101 104 114 80 114C56 114 37 101 37 78Z" fill={`url(#f${uid})`} />
          {eye(59, 77, 'l')}
          {eye(101, 77, 'r')}
          <g className="rio-blush" opacity="0.6"><ellipse cx="43" cy="96" rx="9" ry="6" fill={`url(#r${uid})`} /><ellipse cx="117" cy="96" rx="9" ry="6" fill={`url(#r${uid})`} /></g>
          {/* beak: a small, soft one; closed with a little smile, or open with a mouth */}
          <g className="rio-mouth-closed">
            <path d="M66 89C68 79 92 79 94 89C94 99 87 105 80 105C73 105 66 99 66 89Z" fill={`url(#k${uid})`} />
            <ellipse cx="74" cy="85" rx="5.6" ry="2.6" fill="#fff" opacity="0.55" transform="rotate(-12 74 85)" />
            <path d="M73 108Q80 112 87 108" fill="none" stroke="var(--rio-beak-dark)" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
          </g>
          <g className="rio-mouth-open">
            <path d="M67 91C70 90 90 90 93 91C93 104 87 112 80 112C73 112 67 104 67 91Z" fill="var(--rio-mouth)" />
            <ellipse cx="80" cy="106" rx="6.4" ry="3.6" fill="var(--rio-blush)" />
            <path d="M65 90C67 79 93 79 95 90C88 95 72 95 65 90Z" fill={`url(#k${uid})`} />
            <ellipse cx="74" cy="85" rx="5.6" ry="2.6" fill="#fff" opacity="0.5" transform="rotate(-12 74 85)" />
          </g>
          <path className="rio-sweat" d="M122 54c-4 6-5 9-1 11 4-2 3-5 1-11z" fill="var(--rio-cyan-soft)" />
        </g>
      </g>
    </svg>
  )
}
