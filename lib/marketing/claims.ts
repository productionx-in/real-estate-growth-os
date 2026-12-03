// lib/marketing/claims.ts — commercial claims that need the founder's verification before they appear anywhere public
// (website, pricing page, page metadata, Rio). Each is OFF until verified; tests/website-claims.test.mjs fails if a
// claim's wording appears while it is off. To publish one: verify it, set it to true, and add the wording back where
// listed (the approved wording is kept here so nothing is retyped).
export const VERIFIED_CLAIMS = {
  /** "…built for Indian real estate developers, live in 48 hours." and the setup FAQ ("most teams are live within 48 hours…"). */
  liveIn48Hours: false,
  /** "0% markup pass-through on Meta WhatsApp & telephony" (homepage hero bullet, plans band, pricing badge and meta). */
  zeroMarkupPassThrough: false,
} as const

export const PENDING_CLAIM_WORDING = {
  liveIn48Hours: ['live in 48 hours', 'most teams are live within 48 hours of sharing their inventory and lead list'],
  zeroMarkupPassThrough: ['0% markup on WhatsApp charges', '0% markup pass-through', 'Meta’s WhatsApp message charges, and telephony where you use it, are passed through at cost. Nothing is added on top.'],
} as const

/** Phrases that must not appear in public copy while their claim is unverified. */
export const BLOCKED_PHRASES: RegExp[] = [
  ...(VERIFIED_CLAIMS.liveIn48Hours ? [] : [/48 hours/i]),
  ...(VERIFIED_CLAIMS.zeroMarkupPassThrough ? [] : [/0\s?% markup/i, /zero markup/i]),
]
