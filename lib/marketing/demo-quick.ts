// lib/marketing/demo-quick.ts — the short "Book a walkthrough" form on the public site: five fields, mobile first, no
// e-mail. It posts to the same /api/website/demo-request as the full form on /demo, so a request becomes a prospect
// in RE's Sales pipeline either way. Kept free of React so the rules are testable.

export const BUSINESS_TYPES = [
  { id: 'builder', label: 'Builder / Apartments', companyType: 'developer' as const },
  { id: 'plotting', label: 'Plotting Venture', companyType: 'developer' as const },
  { id: 'channel_partner', label: 'Channel Partner', companyType: 'channel_partner' as const },
  { id: 'other', label: 'Other', companyType: 'developer' as const },
] as const
export type BusinessTypeId = (typeof BUSINESS_TYPES)[number]['id']

export interface QuickDemoInput { name: string; company: string; mobile: string; businessType: string; teamSize: string }

/** An Indian mobile number from whatever was typed: spaces, dashes, a leading 0, 91 or +91 are all accepted.
 *  Returns the ten digits, or null when it is not a valid mobile (ten digits starting 6–9). */
export function indianMobile(raw: string): string | null {
  let d = raw.replace(/[^\d]/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return /^[6-9]\d{9}$/.test(d) ? d : null
}

export type QuickDemoCheck = { ok: true; value: { name: string; company: string; phone: string; businessType: (typeof BUSINESS_TYPES)[number]; teamSize: number } } | { ok: false; field: keyof QuickDemoInput; error: string }

export function checkQuickDemo(i: QuickDemoInput): QuickDemoCheck {
  const name = i.name.trim(), company = i.company.trim()
  if (name.length < 2) return { ok: false, field: 'name', error: 'Enter your full name' }
  if (company.length < 2) return { ok: false, field: 'company', error: 'Enter your company or project name' }
  const mobile = indianMobile(i.mobile)
  if (!mobile) return { ok: false, field: 'mobile', error: 'Enter a 10-digit mobile number' }
  const businessType = BUSINESS_TYPES.find((b) => b.id === i.businessType)
  if (!businessType) return { ok: false, field: 'businessType', error: 'Choose what best describes your business' }
  const teamSize = Number(i.teamSize)
  if (!Number.isInteger(teamSize) || teamSize < 1 || teamSize > 5000) return { ok: false, field: 'teamSize', error: 'Enter your sales team size (1 or more)' }
  return { ok: true, value: { name, company, phone: `+91${mobile}`, businessType, teamSize } }
}

/** The body for POST /api/website/demo-request. */
export function quickDemoBody(v: Extract<QuickDemoCheck, { ok: true }>['value'], timing: { formLoadTime: number; submissionTime: number }, honeypot = '') {
  return {
    name: v.name, phone: v.phone, companyName: v.company, companyType: v.businessType.companyType, teamSize: v.teamSize,
    interest: `Walkthrough · ${v.businessType.label}`.slice(0, 60),
    notes: [`Request: Book a walkthrough (quick form)`, `Company: ${v.company}`, `Business type: ${v.businessType.label}`, `Sales team size: ${v.teamSize}`].join('\n'),
    website_url_hp: honeypot, ...timing,
  }
}
