'use client'
// components/rio/RioExpression.tsx — the one place that decides how an expression is drawn: the SVG character, or an
// optional image for that expression (lib/rio/assets.ts) that falls back to the SVG if it fails to load. Everything that
// shows Rio uses this, so replacing artwork never touches a feature.
import { useState } from 'react'
import { RioAvatar, type RioAvatarProps } from '@/components/rio/RioAvatar'
import { RIO_HEAD_IMAGE, RIO_IMAGE_OVERRIDES } from '@/lib/rio/assets'

export function RioExpression({ expression = 'idle', title, className, ...rest }: RioAvatarProps) {
  // Small placements show the approved head render; a per-expression override wins for full-body placements.
  const src = rest.variant === 'head' ? RIO_HEAD_IMAGE : RIO_IMAGE_OVERRIDES[expression]
  const [failed, setFailed] = useState<string | null>(null)
  if (src && failed !== src) {
    const face = expression === 'blink' ? 'idle' : expression
    // eslint-disable-next-line @next/next/no-img-element -- a small decorative render; the optimiser would only add a hop
    return <img src={src} alt={title ?? ''} aria-hidden={title ? undefined : true} draggable={false} onError={() => setFailed(src)}
      className={`rio-img ${className ?? ''}`} data-rio={face} data-paused={rest.paused || undefined} data-static={rest.still || expression === 'avatar' || undefined} />
  }
  return <RioAvatar expression={expression} title={title} className={className} {...rest} />
}
