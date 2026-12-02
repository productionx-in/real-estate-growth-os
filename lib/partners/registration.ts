// lib/partners/registration.ts — rules for a channel partner's no-login buyer registration (/b/CODE, ?cp=CODE).
// Pure and dependency-free (used by the public route, settings and tests).
//   • Buyers are identified by an Indian mobile number: +91 and ten digits starting 6–9. "098…", "91 98…" and
//     "+91-98…" are the same number.
//   • The attribution window is a workspace setting (org_settings.partners.attributionDays), 7–180 days, default 45.
//   • Receipts show only the last four digits of the buyer's number.

export const DEFAULT_ATTRIBUTION_DAYS = 45
export const MIN_ATTRIBUTION_DAYS = 7
export const MAX_ATTRIBUTION_DAYS = 180

/** "+919876543210" for any common way of writing an Indian mobile number; null otherwise. */
export function normalizeIndianMobile(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!/^[0-9 ()+-]{10,22}$/.test(trimmed) || (trimmed.match(/\+/g) ?? []).length > 1) return null
  let d = trimmed.replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return /^[6-9][0-9]{9}$/.test(d) ? `+91${d}` : null
}

export const phoneLast4 = (normalized: string) => normalized.slice(-4)

export interface PartnerSettings { attributionDays: number }

export function partnerSettingsFromStored(v: unknown): PartnerSettings {
  const days = (v as { attributionDays?: unknown } | null)?.attributionDays
  return { attributionDays: typeof days === 'number' && Number.isInteger(days) && days >= MIN_ATTRIBUTION_DAYS && days <= MAX_ATTRIBUTION_DAYS ? days : DEFAULT_ATTRIBUTION_DAYS }
}

export type ClaimOutcome = 'credited' | 'already_yours' | 'conflict'

/** What the partner sees after registering. Never names the other partner in a conflict. */
export function receiptMessage(o: { outcome: ClaimOutcome; buyerName: string; creditedAt: string | null; lockedUntil: string | null }, fmt: (iso: string) => string): string {
  if (o.outcome === 'credited') return `${o.buyerName} is registered to you until ${o.lockedUntil ? fmt(o.lockedUntil) : 'the end of the credit period'}.`
  if (o.outcome === 'already_yours') return `You already registered ${o.buyerName}${o.creditedAt ? ` on ${fmt(o.creditedAt)}` : ''}. Your credit stands${o.lockedUntil ? ` until ${fmt(o.lockedUntil)}` : ''}.`
  return `${o.buyerName} was registered by another partner${o.creditedAt ? ` on ${fmt(o.creditedAt)}` : ''}, and that credit is still active. Your attempt is on record with this receipt; the developer will see both.`
}

/** "2 Dec 2026, 4:05 pm" in India time. */
export const formatIst = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
