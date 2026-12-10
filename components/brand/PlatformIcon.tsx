// components/brand/PlatformIcon.tsx — a platform's mark in a small tile, wherever the product names one (Meta, Google,
// WhatsApp, the property portals, and the non-platform sources). Decorative by default (the name is always written next to
// it); pass `label` to make it a standalone image. Server-safe: plain SVG, no client JS.
import { Globe, Handshake, FileSpreadsheet, Footprints, Webhook } from 'lucide-react'
import { PLATFORMS, platformOf, type Platform } from '@/components/brand/platforms'
import { cn } from '@/lib/utils/cn'

const GENERIC = { website: Globe, referral: Handshake, walk_in: Footprints, csv: FileSpreadsheet, webhook: Webhook } as const

export function PlatformIcon({ platform, size = 24, label, className }: { platform: Platform | string | null | undefined; size?: number; label?: string; className?: string }) {
  const p = typeof platform === 'string' ? platformOf(platform) : platform
  if (!p) return null
  const inner = Math.round(size * 0.62)
  const aria = label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true as const }
  const Generic = p.id in GENERIC ? GENERIC[p.id as keyof typeof GENERIC] : null
  return (
    <span {...aria} className={cn('inline-flex shrink-0 items-center justify-center rounded-lg border border-default bg-surface', className)} style={{ width: size, height: size }}>
      {p.path ? (
        <svg viewBox="0 0 24 24" width={inner} height={inner} fill={p.colour}><path d={p.path} /></svg>
      ) : Generic ? (
        <Generic width={inner} height={inner} color={p.colour} strokeWidth={2} />
      ) : (
        <span className="font-bold leading-none" style={{ color: p.colour, fontSize: Math.round(size * (p.initials && p.initials.length > 1 ? 0.36 : 0.5)) }}>{p.initials}</span>
      )}
    </span>
  )
}

/** The icon and the name together. Falls back to the plain name when no platform matches. */
export function PlatformLabel({ text, size = 20, className }: { text: string; size?: number; className?: string }) {
  const p = platformOf(text)
  if (!p) return <span className={className}>{text}</span>
  return <span className={cn('inline-flex items-center gap-1.5', className)}><PlatformIcon platform={p} size={size} />{text}</span>
}
export { PLATFORMS }
