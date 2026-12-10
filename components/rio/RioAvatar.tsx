'use client'
// components/rio/RioAvatar.tsx — Rio, drawn: a purple robot bird with a white face, a cyan headset and antenna, and an RE
// badge on the chest. One original SVG; every expression is the `data-rio` attribute and CSS in app/globals.css ("rio-"),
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
const HEAD_BOX = '20 0 120 120'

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
        <circle r="12" fill="var(--rio-cyan)" />
        <circle r="9.6" fill="var(--rio-eye)" />
        <g className="rio-pupil">
          <circle r="6.2" fill="var(--rio-headset)" />
          <circle cx="3.2" cy="-3.6" r="3" fill="#fff" />
          <circle cx="-3" cy="3.4" r="1.3" fill="#fff" opacity="0.9" />
        </g>
      </g>
      <path className="rio-eye-happy" d="M-9.5 3 Q0 -9 9.5 3" fill="none" stroke="var(--rio-eye)" strokeWidth="3.6" strokeLinecap="round" />
      <path className="rio-eye-closed" d="M-9.5 0 Q0 6 9.5 0" fill="none" stroke="var(--rio-eye)" strokeWidth="3.6" strokeLinecap="round" />
      <g transform={`translate(0 ${-18})`}>
        <path className={`rio-brow rio-brow-${side}`} d={side === 'l' ? 'M-10 1.5 Q0 -5 10 0' : 'M-10 0 Q0 -5 10 1.5'} fill="none" stroke="var(--rio-body-deep)" strokeWidth="3" strokeLinecap="round" />
      </g>
    </g>
  )

  return (
    <svg ref={ref} viewBox={box} className={`rio ${className ?? ''}`} data-rio={face} data-static={frozen || undefined} data-paused={paused || undefined}
      role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false">
      <defs>
        <linearGradient id={`b${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--rio-body)" />
          <stop offset="1" stopColor="var(--rio-body-deep)" />
        </linearGradient>
      </defs>
      <g className="rio-float">
        {/* thought dots, sleep z's and sparkles: only some expressions show them */}
        <g className="rio-thought" fill="var(--rio-cyan)"><circle cx="30" cy="32" r="2.4" /><circle cx="21" cy="21" r="3.2" /><circle cx="11" cy="8" r="4.2" /></g>
        <g className="rio-zzz" fill="var(--rio-cyan)" fontWeight="800" fontFamily="inherit"><text x="118" y="28" fontSize="13">z</text><text x="130" y="14" fontSize="10">z</text></g>
        <g className="rio-sparkles" fill="var(--rio-cyan)">
          <path d="M22 44l2.4 6.2 6.2 2.4-6.2 2.4L22 61l-2.4-6-6.2-2.4 6.2-2.4z" />
          <path d="M140 60l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" />
          <path d="M32 112l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="var(--rio-beak)" />
          <path d="M132 108l2.4 6.2 6.2 2.4-6.2 2.4-2.4 6-2.4-6-6.2-2.4 6.2-2.4z" fill="var(--rio-beak)" />
        </g>

        {/* feet and body */}
        <g fill="var(--rio-beak)"><ellipse cx="64" cy="178" rx="10" ry="4.6" /><ellipse cx="96" cy="178" rx="10" ry="4.6" /></g>
        <g className="rio-torso">
          <path d="M46 118c-6 32 6 55 34 55s40-23 34-55c-14 8-54 8-68 0z" fill={`url(#b${uid})`} />
          <ellipse cx="80" cy="150" rx="22" ry="20" fill="var(--rio-face)" />
          <rect x="66" y="139" width="28" height="22" rx="6" fill="var(--rio-badge)" />
          <text x="80" y="155" textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--rio-badge-text)" fontFamily="inherit">RE</text>
          <path d="M52 132c-2 15 4 27 14 33M108 132c2 15-4 27-14 33" fill="none" stroke="var(--rio-cyan)" strokeWidth="2.4" strokeLinecap="round" opacity="0.85" />
        </g>

        {/* wings (the right one waves, the left one presents) */}
        <g className="rio-wing-l"><path d="M54 124C34 120 16 132 16 154c13-2 24-8 34-18z" fill={`url(#b${uid})`} /><path d="M19 151c6-10 15-17 28-20" fill="none" stroke="var(--rio-cyan)" strokeWidth="3" strokeLinecap="round" /></g>
        <g className="rio-wing-r"><path d="M106 124c20-4 38 8 38 30-13-2-24-8-34-18z" fill={`url(#b${uid})`} /><path d="M141 151c-6-10-15-17-28-20" fill="none" stroke="var(--rio-cyan)" strokeWidth="3" strokeLinecap="round" /></g>

        {/* head: crest, antenna, headset, face */}
        <g className="rio-head">
          <g className="rio-antenna">
            <line x1="117" y1="40" x2="124" y2="13" stroke="var(--rio-headset)" strokeWidth="3" strokeLinecap="round" />
            <circle className="rio-ball-glow" cx="124" cy="12" r="9" fill="var(--rio-cyan)" opacity="0.25" />
            <circle className="rio-ball" cx="124" cy="12" r="5.4" fill="var(--rio-cyan)" />
            <circle cx="122.4" cy="10.4" r="1.7" fill="#fff" opacity="0.9" />
          </g>
          <path d="M55 38c-6-12 0-22 12-24-4 8-4 16-3 24z" fill="var(--rio-body-deep)" />
          <path d="M62 36C56 14 70 2 100 4c-11 8-13 20-9 32z" fill={`url(#b${uid})`} />
          <path d="M72 30c1-10 10-17 25-20-7 7-9 14-7 21z" fill="var(--rio-cyan)" />
          <ellipse cx="31" cy="78" rx="9" ry="15.5" fill="var(--rio-headset)" />
          <ellipse cx="31" cy="78" rx="5.4" ry="10.4" fill="none" stroke="var(--rio-cyan)" strokeWidth="2.4" />
          <ellipse cx="129" cy="78" rx="9" ry="15.5" fill="var(--rio-headset)" />
          <ellipse cx="129" cy="78" rx="5.4" ry="10.4" fill="none" stroke="var(--rio-cyan)" strokeWidth="2.4" />
          <ellipse cx="80" cy="72" rx="47" ry="42" fill={`url(#b${uid})`} />
          <path d="M41 78c0-20 17-26 39-17 22-9 39-3 39 17 0 22-17 35-39 35S41 100 41 78z" fill="var(--rio-face)" />
          {eye(61, 77, 'l')}
          {eye(99, 77, 'r')}
          <g className="rio-blush" fill="var(--rio-blush)" opacity="0.35"><ellipse cx="45" cy="95" rx="5" ry="3" /><ellipse cx="115" cy="95" rx="5" ry="3" /></g>
          {/* beak: closed, or open with a mouth */}
          <g className="rio-mouth-closed"><path d="M69 88c3-7 19-7 22 0-1 7-6 11-11 12-5-1-10-5-11-12z" fill="var(--rio-beak)" /><path d="M74 90c3-3 9-3 12 0" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" opacity="0.55" /></g>
          <g className="rio-mouth-open">
            <path d="M70 90c3 0 17 0 20 0-1 8-6 14-10 14s-9-6-10-14z" fill="var(--rio-mouth)" />
            <ellipse cx="80" cy="99" rx="4.6" ry="2.8" fill="var(--rio-blush)" />
            <path d="M69 88c3-7 19-7 22 0-3 3-19 3-22 0z" fill="var(--rio-beak)" />
            <path d="M72 103c3 5 13 5 16 0-4 2-12 2-16 0z" fill="var(--rio-beak-dark)" />
          </g>
          <path className="rio-sweat" d="M124 56c-4 6-5 9-1 11 4-2 3-5 1-11z" fill="var(--rio-cyan-soft)" />
        </g>
      </g>
    </svg>
  )
}
