// lib/support/contact.ts — where Rio hands people to a human (Production X). Nothing is invented: every destination
// comes from configuration, and a destination that isn't configured is simply not offered.
//
//   Product support (how RE works, something not working):
//     • Open a support case            in-app page /{org}/help (always available inside a workspace)
//     • Talk to a Production X Specialist   NEXT_PUBLIC_SUPPORT_WHATSAPP (WhatsApp), NEXT_PUBLIC_SUPPORT_PHONE (call)
//   Real-estate / business guidance:
//     • Chat with our Real Estate Expert on WhatsApp   NEXT_PUBLIC_EXPERT_WHATSAPP (falls back to the support number)
//     • Book a 15-minute walkthrough or consultation  NEXT_PUBLIC_WALKTHROUGH_URL (https only), else the /demo page
import { LEGAL } from '@/lib/legal'

export type HandoffKind = 'product' | 'expert'

/** Digits only, with country code (e.g. 919876543210). Returns null unless it looks like a real number. */
export function normaliseWhatsApp(raw: string | null | undefined): string | null {
  const digits = (raw ?? '').replace(/[^\d]/g, '')
  return digits.length >= 10 && digits.length <= 15 ? digits : null
}

/** wa.me click-to-chat link with a pre-filled message, or null when no number is configured. */
export function whatsAppLink(text: string, raw: string | null | undefined = process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP): string | null {
  const n = normaliseWhatsApp(raw)
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null
}

export const supportEmail = () => LEGAL.supportEmail ?? LEGAL.salesEmail ?? null

/** A number customers can call for a specialist (NEXT_PUBLIC_SUPPORT_PHONE, digits with country code); null hides "Call". */
export const supportPhone = (raw: string | null | undefined = process.env.NEXT_PUBLIC_SUPPORT_PHONE) => normaliseWhatsApp(raw)

/** The real-estate expert's WhatsApp: its own number when configured, else the support number. */
export const expertWhatsAppNumber = (
  expert: string | null | undefined = process.env.NEXT_PUBLIC_EXPERT_WHATSAPP,
  support: string | null | undefined = process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP,
) => normaliseWhatsApp(expert) ?? normaliseWhatsApp(support)

/** A booking page for a 15-minute walkthrough: only a configured https URL; otherwise RE's own /demo form. */
export function walkthroughHref(raw: string | null | undefined = process.env.NEXT_PUBLIC_WALKTHROUGH_URL): { href: string; external: boolean } {
  const v = (raw ?? '').trim()
  if (/^https:\/\/[^\s/$.?#].[^\s]*$/i.test(v)) return { href: v, external: true }
  return { href: '/demo?interest=consultation', external: false }
}

export interface HandoffOption { id: 'support_case' | 'specialist_whatsapp' | 'specialist_call' | 'expert_whatsapp' | 'walkthrough' | 'email'; label: string; href: string; external: boolean }

/**
 * The human options for a handoff. Product support: a support case (inside a workspace) and a Production X
 * Specialist (WhatsApp / call, when configured). Real-estate guidance: the expert on WhatsApp (when configured) and
 * a 15-minute walkthrough or consultation. E-mail is the last resort when nothing else is configured.
 */
export function handoffOptions(kind: HandoffKind, ctx: { orgSlug?: string; page?: string; env?: Partial<Record<'support' | 'phone' | 'expert' | 'walkthrough', string | null>> }): HandoffOption[] {
  const env = ctx.env ?? {}
  const support = 'support' in env ? env.support : process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP
  const phone = supportPhone('phone' in env ? env.phone : undefined)
  const where = ctx.page ? ` (on ${ctx.page})` : ''
  const out: HandoffOption[] = []
  if (kind === 'product') {
    if (ctx.orgSlug) out.push({ id: 'support_case', label: 'Open a support case', href: `/${ctx.orgSlug}/help`, external: false })
    const wa = whatsAppLink(`Hi, I need help with RE by PX${where}.`, support)
    if (wa) out.push({ id: 'specialist_whatsapp', label: 'Talk to a Production X Specialist', href: wa, external: true })
    else if (phone) out.push({ id: 'specialist_call', label: 'Call a Production X Specialist', href: `tel:+${phone}`, external: true })
  } else {
    const n = expertWhatsAppNumber('expert' in env ? env.expert : undefined, support)
    if (n) out.push({ id: 'expert_whatsapp', label: 'Chat with our Real Estate Expert on WhatsApp', href: `https://wa.me/${n}?text=${encodeURIComponent('Hi, I would like guidance from the Production X real-estate team.')}`, external: true })
    const w = walkthroughHref('walkthrough' in env ? env.walkthrough : undefined)
    out.push({ id: 'walkthrough', label: 'Book a 15-minute consultation', href: w.href, external: w.external })
  }
  const mail = supportEmail()
  if (!out.length && mail) out.push({ id: 'email', label: 'E-mail us', href: `mailto:${mail}`, external: true })
  return out
}
