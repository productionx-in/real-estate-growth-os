// lib/legal.ts — every company fact and commercial term the legal pages (Privacy, Terms, Refund & Cancellation,
// Data deletion, Security, Disclaimer, About, Contact) rely on, in one place. Only facts supplied by the owner are set;
// the registered legal name and CIN stay null until the company is incorporated, and the pages then say "Production X"
// (the trading name) rather than guess. Not yet reviewed by counsel.
export const LEGAL = {
  /** Trading name used on the site. */
  brand: 'Production X',
  /** Registered legal name exactly as on the certificate of incorporation (e.g. "… Private Limited"). Unconfirmed. */
  legalName: null as string | null,
  product: 'RE',
  lastUpdated: '9 December 2026',
  /** Corporate Identification Number (MCA). */
  cin: null as string | null,
  /** Registered office address, as on the certificate of incorporation. */
  registeredAddress: null as string | null,
  /** Where privacy requests and complaints go. One address for everything (supplied by the owner, 26 Nov 2026). */
  privacyEmail: 're@productionx.in' as string | null,
  /** General enquiries / sales and customer support contact points. */
  salesEmail: 're@productionx.in' as string | null,
  supportEmail: 're@productionx.in' as string | null,
  phone: '+91 70753 23598' as string | null,
  /** Where Production X operates from (supplied by the owner, 9 Dec 2026). Not a registered-office claim. */
  location: 'Hyderabad, Telangana, India',
  /** Public site address of the product. */
  siteHost: 're.productionx.in',
  /** Grievance officer (DPDP Act 2023 / IT Rules): name and email. */
  grievanceOfficer: { name: 'G. Komala Devi', email: 're@productionx.in' } as { name: string; email: string } | null,
  /** City whose courts have jurisdiction under the Terms. */
  jurisdictionCity: 'Hyderabad' as string | null,
  /** The owner has supplied the details above and approved publishing (9 Dec 2026). Switches off the draft banner and noindex. */
  confirmed: true,
}

/** The name to use in legal text: the registered name once confirmed, otherwise the trading name. */
export const legalEntity = () => LEGAL.legalName ?? LEGAL.brand

/**
 * Refund and cancellation terms that are a business decision. null = not decided yet: the Refund & Cancellation page
 * shows a placeholder and promises nothing. Facts the product already enforces are stated on the page directly.
 */
export const REFUND_TERMS = {
  /** Part of a prepaid period that is unused when a customer cancels mid-period. */
  unusedPeriod: 'is not refunded automatically; ask us and we will review the request',
  /** Any window in which a first payment can be refunded in full. */
  firstPaymentWindow: 'there is no fixed refund window; we review each request on its merits',
  /** Onboarding / setup fees. */
  setupFees: 'are reviewed case by case, depending on the work already done',
  /** Days within which a refund request is answered. null = no fixed number is promised. */
  responseDays: null as number | null,
}

/** Service providers that process data for RE (keep in step with the code and payment_gateway_configs). */
export const SUBPROCESSORS = [
  { name: 'Supabase', purpose: 'Database, authentication and file storage' },
  { name: 'Vercel', purpose: 'Application hosting' },
  { name: 'Resend', purpose: 'Transactional email (invitations, password resets, notifications)' },
  { name: 'Razorpay', purpose: 'Payment processing for subscriptions (card and UPI details are handled by Razorpay, not stored by RE)' },
]

/**
 * Payment providers integrated in code but not yet processing customer data. Listed in the Privacy Policy only when
 * `active` is true — switch it on in the same change that enables the provider for customers.
 */
export const PENDING_SUBPROCESSORS = [
  { name: 'Google (Gemini)', purpose: 'Reading a map layout picture to propose plot outlines, only when Production X staff run Vision Extract on a map set-up request (the picture is sent; no buyer, lead or contact data is)', active: false },
  { name: 'Cashfree Payments', purpose: 'Payment processing for subscriptions, including UPI AutoPay mandates (payment details are handled by Cashfree, not stored by RE)', active: false },
]

/** Services that receive or send data only when a customer connects them to their own workspace. */
export const CUSTOMER_CONNECTED_SERVICES = ['Meta (Facebook and Instagram lead forms, WhatsApp Business)', 'Google Ads lead forms', 'Property portals, where the portal grants API access']

/** Which legal/company facts are still missing — shown to staff and used by tests and the readiness checklist. */
export function missingLegalFacts(): string[] {
  const missing: string[] = []
  // Registered legal name, CIN and registered office stay empty until the company is incorporated; the pages use the
  // trading name and the city meanwhile, so they are not blockers.
  if (!LEGAL.privacyEmail) missing.push('Privacy contact email')
  if (!LEGAL.supportEmail) missing.push('Customer support email')
  if (!LEGAL.grievanceOfficer) missing.push('Grievance officer name and email')
  if (!LEGAL.jurisdictionCity) missing.push('Jurisdiction city')
  return missing
}
