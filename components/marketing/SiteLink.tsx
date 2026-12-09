// components/marketing/SiteLink.tsx — a link whose address comes from Console → Website content: a site path opens
// in place (next/link), an https:// address opens in a new tab. Addresses are already checked by
// lib/site-content/schema.ts (no javascript:, data: or other schemes).
import Link from 'next/link'
import type { ReactNode } from 'react'

export function SiteLink({ href, className, children, prefetch }: { href: string; className?: string; children: ReactNode; prefetch?: boolean }) {
  if (/^https:\/\//i.test(href)) return <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>
  return <Link href={href} prefetch={prefetch} className={className}>{children}</Link>
}
