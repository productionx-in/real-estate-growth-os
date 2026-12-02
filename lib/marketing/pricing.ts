// lib/marketing/pricing.ts
// Public price list and ROI maths for the marketing site (/, /pricing, /demo).
// Prices are list prices in INR, excluding GST, as set in docs/product-strategy/BUSINESS_MODEL.md.
// This file drives what prospects see; what a workspace is actually entitled to lives in the
// subscription catalogue (subscription_plans / lib/subscriptions/config.ts) and is set at provisioning.

/**
 * Public prices are switched off until the founder approves final packages (pricing research in progress,
 * 19 Nov 2026). While off, the site shows the packages and what they include, never an amount, and every price
 * figure below is a draft that no visitor sees. Turn on by setting NEXT_PUBLIC_PRICES_PUBLISHED=true in the
 * deployment's environment — no code change — once the figures here match the approved, published catalogue.
 */
export const PRICES_PUBLISHED = process.env.NEXT_PUBLIC_PRICES_PUBLISHED === 'true'

/** Plan codes accepted by POST /api/public/onboarding-requests. */
export type RequestPlanCode = 'starter' | 'growth' | 'enterprise'

/** A plan feature. `soon` marks scheduled work that is not live yet — the site labels it, never implies it exists. */
export interface PlanFeature {
  text: string
  soon?: boolean
}

export interface PublicPlan {
  id: 'pilot' | 'growth' | 'pro' | 'archive' | 'agencies'
  name: string
  /** Projects and seats the tier is sized for, e.g. "2 projects · 15 seats". */
  limits: string | null
  audience: string
  monthlyInr: number | null
  annualInr: number | null
  includedUsers: number | null
  extraUserInr: number | null
  requestPlanCode: RequestPlanCode
  companyType: 'developer' | 'channel_partner'
  highlight: boolean
  features: PlanFeature[]
  cta: string
}

/**
 * Developer tiers (revision brief P2.9): a hybrid base plus a project band. No amounts until the founder approves
 * them — every tier is "talk to us" (monthlyInr null). Agencies keep their own plan (AGENCY_PLAN), shown apart.
 */
export const PUBLIC_PLANS: PublicPlan[] = [
  {
    id: 'pilot',
    name: '90-Day Paid Pilot',
    limits: '1 project · your sales team',
    audience: 'Prove it on one live project before you commit',
    monthlyInr: null, annualInr: null, includedUsers: null, extraUserInr: null,
    requestPlanCode: 'starter',
    companyType: 'developer',
    highlight: false,
    features: [
      { text: 'Set up with you: inventory, lead sources, routing and training' },
      { text: 'A success target agreed up front' },
      { text: 'Everything in Growth for one project' },
      { text: 'Moves straight into Growth or Pro, with all your data' },
    ],
    cta: 'Talk to us',
  },
  {
    id: 'growth',
    name: 'Growth',
    limits: '2 projects · 15 seats',
    audience: 'Developers selling one or two live projects',
    monthlyInr: null, annualInr: null, includedUsers: null, extraUserInr: null,
    requestPlanCode: 'growth',
    companyType: 'developer',
    highlight: true,
    features: [
      { text: 'Live plot and flat inventory with holds and bookings' },
      { text: '1-tap calling desk with callbacks and the last notes on screen' },
      { text: 'Cost sheets with PLC, loaded from live units' },
      { text: 'Zero-login channel-partner links with timestamped receipts' },
      { text: 'Routing, fair rotation, follow-up reminders and escalation' },
      { text: 'Website forms, CSV and API; Meta and Google lead forms when connected' },
      { text: 'Reports with date ranges and MIS export' },
    ],
    cta: 'Book a demo',
  },
  {
    id: 'pro',
    name: 'Pro Multi-Project',
    limits: '4 projects · 25 seats',
    audience: 'Developers running several projects and teams',
    monthlyInr: null, annualInr: null, includedUsers: null, extraUserInr: null,
    requestPlanCode: 'enterprise',
    companyType: 'developer',
    highlight: false,
    features: [
      { text: 'Everything in Growth' },
      { text: 'Teams with their own leaders and projects' },
      { text: 'Share projects with partner agencies and review their registrations' },
      { text: 'Performance, leaderboards and rewards' },
      { text: 'Interactive plot maps linked to inventory (per project)' },
    ],
    cta: 'Talk to us',
  },
  {
    id: 'archive',
    name: 'Archive Hold',
    limits: 'Between launches',
    audience: 'Projects sold out, next launch not yet live',
    monthlyInr: null, annualInr: null, includedUsers: null, extraUserInr: null,
    requestPlanCode: 'starter',
    companyType: 'developer',
    highlight: false,
    features: [
      { text: 'Every lead, booking and document kept, read-only' },
      { text: 'Full workspace export at any time' },
      { text: 'Switch back to Growth or Pro when the next project launches' },
    ],
    cta: 'Talk to us',
  },
]

/** Channel-partner agencies: their own workspace and plan, shown below the developer tiers. */
export const AGENCY_PLAN: PublicPlan = {
  id: 'agencies',
  name: 'RE for Agencies',
  limits: null,
  audience: 'Channel-partner agencies and brokerages',
  monthlyInr: null, annualInr: null, includedUsers: null, extraUserInr: null,
  requestPlanCode: 'starter',
  companyType: 'channel_partner',
  highlight: false,
  features: [
    { text: 'Every lead source in one inbox' },
    { text: 'Follow-up reminders' },
    { text: 'Register buyers with partner developers' },
    { text: 'Your own independent workspace — your leads stay yours' },
  ],
  cta: 'Talk to us',
}

/** Every package a prospect can ask about (demo form, Rio). */
export const REQUEST_PLANS: PublicPlan[] = [...PUBLIC_PLANS, AGENCY_PLAN]

/** Trust commitments shown on /pricing (founder's wording, revision brief P2.9). */
export const TRUST_BADGES = [
  { title: '0% markup pass-through', body: 'Meta’s WhatsApp message charges, and telephony where you use it, are passed through at cost. Nothing is added on top.' },
  { title: 'Permanent 1-click full data export', body: 'The workspace owner can download every record as CSV and JSON at any time, on every plan.' },
  { title: 'Your data, separated in the database', body: 'Each company’s data is isolated by row-level security, not just hidden in the app.' },
] as const

/**
 * The draft reference price behind the ROI calculator (docs/product-strategy/BUSINESS_MODEL.md). Never shown while
 * prices are unpublished; replace with the approved Growth figures when they are published.
 */
export const ROI_REFERENCE_PLAN: PublicPlan = {
  ...PUBLIC_PLANS[1], monthlyInr: 12000, annualInr: 120000, includedUsers: 10, extraUserInr: 900,
}

export const ONBOARDING_FEE_INR = 25000

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
export const formatInr = (n: number) => inr.format(Math.round(n))

/** Monthly price for a plan with `users` seats (null for quote-only plans). */
export function monthlyPriceFor(plan: PublicPlan, users: number): number | null {
  if (plan.monthlyInr === null || plan.includedUsers === null || plan.extraUserInr === null) return null
  const extra = Math.max(0, Math.ceil(users) - plan.includedUsers)
  return plan.monthlyInr + extra * plan.extraUserInr
}

export interface RoiInput {
  /** Monthly ad + portal spend in INR. */
  monthlySpendInr: number
  /** Leads received per month. */
  monthlyLeads: number
  /** Share of leads never contacted or contacted too late to matter, 0–100. */
  leakagePct: number
  /** Share of those leads RE helps you reach in time, 0–100. */
  recoveryPct: number
  /** Salespeople who need a login. */
  users: number
}

export interface RoiResult {
  costPerLead: number
  leadsLost: number
  spendWasted: number
  leadsRecovered: number
  spendRecovered: number
  subscription: number
  /** Recovered ad value per rupee of subscription. */
  multiple: number
}

const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo)

/**
 * Illustrative only: values recovered ad spend (cost per lead × leads rescued), not revenue.
 * Never claims closed sales — the site states this next to the calculator.
 */
export function estimateRoi(input: RoiInput, plan: PublicPlan = ROI_REFERENCE_PLAN): RoiResult {
  const spend = clamp(input.monthlySpendInr, 0, 1e9)
  const leads = clamp(input.monthlyLeads, 0, 1e7)
  const leak = clamp(input.leakagePct, 0, 100) / 100
  const recovery = clamp(input.recoveryPct, 0, 100) / 100
  const users = clamp(input.users, 1, 10000)
  const costPerLead = leads > 0 ? spend / leads : 0
  const leadsLost = leads * leak
  const leadsRecovered = leadsLost * recovery
  const subscription = monthlyPriceFor(plan, users) ?? 0
  const spendRecovered = leadsRecovered * costPerLead
  return {
    costPerLead,
    leadsLost,
    spendWasted: leadsLost * costPerLead,
    leadsRecovered,
    spendRecovered,
    subscription,
    multiple: subscription > 0 ? spendRecovered / subscription : 0,
  }
}
