'use client'
// components/rio/RioExpression.tsx — the one place that decides how an expression is drawn: the SVG character, or an
// optional image for that expression (lib/rio/assets.ts) that falls back to the SVG if it fails to load. Everything that
// shows Rio uses this, so replacing artwork never touches a feature.
import { useState } from 'react'
import { RioAvatar, type RioAvatarProps } from '@/components/rio/RioAvatar'
import { RIO_IMAGE_OVERRIDES } from '@/lib/rio/assets'

export function RioExpression({ expression = 'idle', title, className, ...rest }: RioAvatarProps) {
  const src = RIO_IMAGE_OVERRIDES[expression]
  const [failed, setFailed] = useState<string | null>(null)
  if (src && failed !== src) {
    // eslint-disable-next-line @next/next/no-img-element -- a small decorative render; the optimiser would only add a hop
    return <img src={src} alt={title ?? ''} aria-hidden={title ? undefined : true} className={className} draggable={false} onError={() => setFailed(src)} />
  }
  return <RioAvatar expression={expression} title={title} className={className} {...rest} />
}
