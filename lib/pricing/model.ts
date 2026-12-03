// lib/pricing/model.ts — the pricing models the console offers (Console → Pricing) and how each becomes the
// stored catalogue fields billing uses (subscription_plan_versions, 20260125). Pure; shared by the console form,
// its API route, the public /pricing page and tests. Money is in paise (1 rupee = 100) everywhere here.
//
//   package   ₹X a month includes N users; each extra user ₹Y a month.
//   per_user  ₹Y per user a month, minimum N users (stored as: base = Y × N with N included, extra users at Y).
//   fixed     ₹X a month for up to N users; no extra users.
//   quote     no published amount ("Talk to us"); not purchasable in the app.
//
// Annual price: set explicitly, or "P% off" 12 months, or "M months free", or not offered. Extra users on annual
// billing are charged for the same number of months as the base (annual_seat_months), so the discount is the same.

export const PRICING_MODELS = ['package', 'per_user', 'fixed', 'quote'] as const
export type PricingModel = (typeof PRICING_MODELS)[number]
export const ANNUAL_MODES = ['explicit', 'percent_off', 'months_free', 'none'] as const
export type AnnualMode = (typeof ANNUAL_MODES)[number]

export const MODEL_LABEL: Record<PricingModel, { label: string; help: string }> = {
  package: { label: 'Package + extra users', help: 'A monthly price that includes a number of users; each extra user costs a set amount.' },
  per_user: { label: 'Per user, with a minimum', help: 'A price per user per month, with a minimum number of users billed (e.g. minimum 5).' },
  fixed: { label: 'Fixed package', help: 'One price for up to a number of users. No extra users can be added.' },
  quote: { label: 'Talk to us (no price shown)', help: 'No amount on the website; customers ask for a quote. Not purchasable in the app.' },
}
export const ANNUAL_LABEL: Record<AnnualMode, string> = {
  explicit: 'Set the annual price', percent_off: '% off 12 months', months_free: 'Months free', none: 'Monthly only',
}

export interface PriceInput {
  model: PricingModel
  /** Rupees. package/fixed: the monthly package price; per_user: ignored. 0 = monthly billing not offered. */
  monthlyRupees: number
  /** Rupees per extra user a month (package) or per user a month (per_user). */
  perUserRupees: number
  /** package/fixed: users included; per_user: the minimum billed. */
  users: number
  annualMode: AnnualMode
  /** explicit: annual price in rupees; percent_off: 0–90; months_free: 0–11. */
  annualValue: number
  /** Monthly billing offered (when false, only annual). */
  monthlyOffered: boolean
  setupFeeRupees: number
  /** The setup fee is waived when the customer pays annually. */
  setupWaivedAnnual?: boolean
}

export interface StoredPrice {
  pricing_model: PricingModel
  included_seats: number
  min_users: number | null
  monthly_cents: number
  annual_cents: number
  seat_cents: number
  annual_pricing: AnnualMode
  annual_value: number | null
  annual_seat_months: number
  setup_fee_cents: number
  setup_fee_waived_annual?: boolean
}

const paise = (r: number) => Math.round(r * 100)
const ok = (n: number) => Number.isFinite(n) && n >= 0

/** Turns the form into catalogue fields, or explains what's wrong. */
export function toStoredPrice(i: PriceInput): { ok: true; price: StoredPrice } | { ok: false; error: string } {
  if (!PRICING_MODELS.includes(i.model)) return { ok: false, error: 'Choose a pricing model.' }
  if (!Number.isInteger(i.users) || i.users < 1 || i.users > 10000) return { ok: false, error: i.model === 'per_user' ? 'The minimum number of users must be 1–10,000.' : 'Users included must be 1–10,000.' }
  if (!ok(i.setupFeeRupees)) return { ok: false, error: 'The setup fee cannot be negative.' }
  if (i.model === 'quote') {
    return { ok: true, price: { pricing_model: 'quote', included_seats: i.users, min_users: null, monthly_cents: 0, annual_cents: 0, seat_cents: 0, annual_pricing: 'none', annual_value: null, annual_seat_months: 10, setup_fee_cents: paise(i.setupFeeRupees), setup_fee_waived_annual: false } }
  }
  if (!ok(i.monthlyRupees) || !ok(i.perUserRupees)) return { ok: false, error: 'Prices cannot be negative.' }
  const monthlyBase = i.model === 'per_user' ? paise(i.perUserRupees) * i.users : paise(i.monthlyRupees)
  const seat = i.model === 'fixed' ? 0 : paise(i.perUserRupees)
  if (monthlyBase <= 0) return { ok: false, error: i.model === 'per_user' ? 'Enter the price per user.' : 'Enter the monthly price.' }
  if (i.model === 'package' && seat <= 0) return { ok: false, error: 'Enter the extra-user price (or choose Fixed package if extra users are not allowed).' }

  let annual = 0, months = 10, value: number | null = null
  switch (i.annualMode) {
    case 'explicit':
      if (!(i.annualValue > 0)) return { ok: false, error: 'Enter the annual price.' }
      annual = paise(i.annualValue); months = Math.round((annual / monthlyBase) * 100) / 100; value = i.annualValue
      if (months <= 0 || months > 12) return { ok: false, error: 'The annual price must be more than 0 and at most 12 × the monthly price.' }
      break
    case 'percent_off':
      if (!(i.annualValue >= 0 && i.annualValue <= 90)) return { ok: false, error: 'The annual discount must be 0–90%.' }
      months = Math.round(12 * (1 - i.annualValue / 100) * 100) / 100; annual = Math.round(monthlyBase * months); value = i.annualValue
      break
    case 'months_free':
      if (!(Number.isInteger(i.annualValue) && i.annualValue >= 0 && i.annualValue <= 11)) return { ok: false, error: 'Months free must be 0–11.' }
      months = 12 - i.annualValue; annual = monthlyBase * months; value = i.annualValue
      break
    case 'none':
      annual = 0
      break
    default: return { ok: false, error: 'Choose how the annual price is set.' }
  }
  const monthly = i.monthlyOffered ? monthlyBase : 0
  if (monthly === 0 && annual === 0) return { ok: false, error: 'Offer at least monthly or annual billing.' }
  return { ok: true, price: {
    pricing_model: i.model, included_seats: i.users, min_users: i.model === 'per_user' ? i.users : null,
    monthly_cents: monthly, annual_cents: annual, seat_cents: seat, annual_pricing: i.annualMode, annual_value: value,
    annual_seat_months: Math.min(12, Math.max(0.01, months)), setup_fee_cents: paise(i.setupFeeRupees),
    setup_fee_waived_annual: Boolean(i.setupWaivedAnnual) && i.setupFeeRupees > 0 && annual > 0,
  } }
}

/** What a customer pays for `users` on a cycle, before discounts and GST (paise), or null when not offered. */
export function quote(p: Pick<StoredPrice, 'pricing_model' | 'included_seats' | 'monthly_cents' | 'annual_cents' | 'seat_cents' | 'annual_seat_months'>, users: number, cycle: 'monthly' | 'annual'): number | null {
  if (p.pricing_model === 'quote') return null
  const base = cycle === 'annual' ? p.annual_cents : p.monthly_cents
  if (base <= 0) return null
  const extra = Math.max(0, Math.ceil(users) - p.included_seats)
  if (extra > 0 && p.seat_cents <= 0) return null // fixed package: more users than allowed
  return base + Math.ceil(extra * p.seat_cents * (cycle === 'annual' ? p.annual_seat_months : 1))
}

/** The monthly-equivalent of the annual price, for "₹X / month, billed yearly". */
export const annualMonthly = (p: Pick<StoredPrice, 'annual_cents'>) => Math.round(p.annual_cents / 12)

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
export const rupees = (paiseAmount: number) => inr.format(Math.round(paiseAmount / 100))

/** One line describing the price, e.g. "₹600 per user / month · minimum 5 users". */
export function describePrice(p: StoredPrice): string {
  switch (p.pricing_model) {
    case 'quote': return 'Talk to us'
    case 'per_user': return `${rupees(p.seat_cents)} per user / month · minimum ${p.min_users ?? p.included_seats} users`
    case 'fixed': return `${rupees(p.monthly_cents || annualMonthly(p))} / month · up to ${p.included_seats} users`
    case 'package': return `${rupees(p.monthly_cents || annualMonthly(p))} / month · ${p.included_seats} users included · ${rupees(p.seat_cents)} per extra user`
  }
}

/** "Save 17%" for annual against 12 × monthly, or null. */
export function annualSaving(p: Pick<StoredPrice, 'monthly_cents' | 'annual_cents'>): number | null {
  if (!(p.monthly_cents > 0 && p.annual_cents > 0)) return null
  const pct = Math.round((1 - p.annual_cents / (p.monthly_cents * 12)) * 100)
  return pct > 0 ? pct : null
}

/** The form values for an existing stored price (editing creates the next version from these). */
export function toInput(p: StoredPrice): PriceInput {
  const base = p.monthly_cents || (p.annual_seat_months > 0 ? Math.round(p.annual_cents / p.annual_seat_months) : 0)
  return {
    model: p.pricing_model,
    monthlyRupees: p.pricing_model === 'per_user' ? 0 : base / 100,
    perUserRupees: p.seat_cents / 100,
    users: p.min_users ?? p.included_seats,
    annualMode: p.annual_pricing,
    annualValue: p.annual_pricing === 'explicit' ? p.annual_cents / 100 : (p.annual_value ?? 0),
    monthlyOffered: p.monthly_cents > 0 || p.pricing_model === 'quote',
    setupFeeRupees: p.setup_fee_cents / 100,
    setupWaivedAnnual: Boolean(p.setup_fee_waived_annual),
  }
}

// ── Discounts ──────────────────────────────────────────────────────────────────────────────────
export type DiscountKind = 'percent' | 'amount'
export type DiscountDuration = 'once' | 'repeating' | 'forever'
export const DURATION_LABEL: Record<DiscountDuration, string> = { once: 'First invoice only', repeating: 'For a number of billing periods', forever: 'For as long as the plan runs' }

export interface DiscountInput {
  code: string | null; name: string; publicLabel: string | null; kind: DiscountKind; value: number
  planCodes: string[] | null; cycles: ('monthly' | 'annual')[]; duration: DiscountDuration; periods: number | null
  startsAt: string | null; endsAt: string | null; maxRedemptions: number | null; showOnWebsite: boolean
}

export function cleanDiscountCode(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim().toUpperCase() : ''
  return s ? (/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(s) ? s : 'INVALID') : null
}

export function validateDiscount(d: DiscountInput): string | null {
  if (d.code === 'INVALID') return 'Codes are 3–32 letters, numbers, - or _.'
  if (!d.name || d.name.trim().length < 2) return 'Give the discount a name.'
  if (d.kind === 'percent' && !(d.value > 0 && d.value <= 100)) return 'A percentage must be between 0 and 100.'
  if (d.kind === 'amount' && !(d.value > 0)) return 'Enter the amount off.'
  if (!d.cycles.length) return 'Choose monthly, annual or both.'
  if (d.duration === 'repeating' && !(Number.isInteger(d.periods) && (d.periods as number) >= 1 && (d.periods as number) <= 60)) return 'Billing periods must be 1–60.'
  if (d.startsAt && d.endsAt && d.startsAt >= d.endsAt) return 'The end must be after the start.'
  if (d.maxRedemptions !== null && !(Number.isInteger(d.maxRedemptions) && d.maxRedemptions >= 1)) return 'The use limit must be at least 1.'
  if (!d.code && !d.showOnWebsite && !d.publicLabel) return null
  return null
}

/** Paise off a subtotal (never below ₹1). */
export function discountOff(d: { kind: DiscountKind; value: number }, subtotal: number): number {
  const off = d.kind === 'percent' ? Math.floor((subtotal * d.value) / 100) : Math.round(d.value * 100)
  return Math.max(0, Math.min(off, subtotal - 100))
}
