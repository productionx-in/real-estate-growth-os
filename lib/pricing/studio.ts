// lib/pricing/studio.ts — the logic behind Console → Pricing's editor ("pricing studio"), kept apart from the React
// components so it can be tested. Nothing here talks to the database: saving still goes through the existing
// /api/platform/pricing actions (updatePlan, savePrices), so versioning, audit and RLS are unchanged.
//
//   • One feature checklist in the editor, stored where it always was: "in-app" features on the price version
//     (subscription_plan_versions.features), "website" features on the plan (website_features, with "coming soon").
//   • Which parts changed, so one Save button sends only what is needed: display only → updatePlan (no new version);
//     prices or limits → savePrices (a new version).
//   • Website order by moving a plan up or down instead of typing numbers.
//   • What a customer pays for a team size, with the setup fee.
import { quote, type PriceInput, type StoredPrice } from '@/lib/pricing/model'
import type { PlanView } from '@/lib/marketing/pricing-view'

export type FeatureTag = 'both' | 'in_app' | 'website' | 'soon'
export interface StudioFeature { text: string; tag: FeatureTag }
export const FEATURE_TAG_LABEL: Record<FeatureTag, string> = { both: 'App + website', in_app: 'In-app only', website: 'Website only', soon: 'Coming soon' }

const key = (s: string) => s.trim().toLowerCase()

/** The editor's single list, from what is stored: website features first (their order is what the page shows), then in-app-only ones. */
export function mergeFeatures(inApp: string[], website: { text: string; soon?: boolean }[]): StudioFeature[] {
  const app = new Set(inApp.map(key).filter(Boolean))
  const out: StudioFeature[] = []
  const seen = new Set<string>()
  for (const w of website) {
    const k = key(w.text)
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push({ text: w.text.trim(), tag: w.soon ? 'soon' : app.has(k) ? 'both' : 'website' })
  }
  for (const f of inApp) {
    const k = key(f)
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push({ text: f.trim(), tag: 'in_app' })
  }
  return out
}

/** Back to the two stored lists. Blank rows are dropped; a "coming soon" feature is never an in-app entitlement. */
export function splitFeatures(items: StudioFeature[]): { inApp: string[]; website: { text: string; soon?: boolean }[] } {
  const inApp: string[] = []
  const website: { text: string; soon?: boolean }[] = []
  const seen = new Set<string>()
  for (const f of items) {
    const text = f.text.trim()
    if (!text || seen.has(key(text))) continue
    seen.add(key(text))
    if (f.tag === 'both' || f.tag === 'in_app') inApp.push(text)
    if (f.tag === 'both' || f.tag === 'website') website.push({ text })
    if (f.tag === 'soon') website.push({ text, soon: true })
  }
  return { inApp, website }
}

export function moveItem<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const to = index + dir
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list
  const next = list.slice()
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

/**
 * Moving a plan up or down the website list: the new order, numbered 10, 20, 30… Returns only the plans whose number
 * changes, so the console saves as few as possible. Plans with equal numbers are ordered by name first (as the page does).
 */
export function reorderPlans<P extends { code: string; name: string; displayOrder: number }>(plans: P[], code: string, dir: -1 | 1): { code: string; displayOrder: number }[] {
  const sorted = plans.slice().sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name))
  const i = sorted.findIndex((p) => p.code === code)
  const moved = moveItem(sorted, i, dir)
  if (moved === sorted) return []
  return moved.map((p, n) => ({ code: p.code, displayOrder: (n + 1) * 10, before: p.displayOrder }))
    .filter((p) => p.displayOrder !== p.before).map(({ code: c, displayOrder }) => ({ code: c, displayOrder }))
}

export interface DisplayDraft {
  name: string; description: string; isActive: boolean; publicVisible: boolean; displayOrder: number; highlightLabel: string
  audience: string; limitsLabel: string; ctaLabel: string
}
export interface LimitsDraft { maxProjects: string; maxUnits: string; maxLeads: string; trialDays: string }
export interface StudioDraft { display: DisplayDraft; price: PriceInput; limits: LimitsDraft; features: StudioFeature[] }

const norm = (v: unknown) => JSON.stringify(v)
/** What a save has to send. Website-feature edits are display; in-app feature edits belong to the price version. */
export function changedParts(initial: StudioDraft, now: StudioDraft): { display: boolean; prices: boolean } {
  const a = splitFeatures(initial.features), b = splitFeatures(now.features)
  return {
    display: norm(initial.display) !== norm(now.display) || norm(a.website) !== norm(b.website),
    prices: norm(initial.price) !== norm(now.price) || norm(initial.limits) !== norm(now.limits) || norm(a.inApp) !== norm(b.inApp),
  }
}

/** The label on the save bar. */
export function saveLabel(parts: { display: boolean; prices: boolean }, nextVersion: number): string {
  if (parts.prices) return `Save & publish v${nextVersion}`
  if (parts.display) return 'Save website details'
  return 'Saved'
}

export interface CostLine { subtotal: number; setup: number; total: number; setupWaived: boolean }
/** What a customer pays for `users` on a billing cycle, before GST, in paise; null if this plan can't be bought at that size. */
export function costFor(p: StoredPrice, users: number, cycle: 'monthly' | 'annual'): CostLine | null {
  const subtotal = quote(p, users, cycle)
  if (subtotal === null) return null
  const setupWaived = cycle === 'annual' && Boolean(p.setup_fee_waived_annual) && p.setup_fee_cents > 0
  const setup = setupWaived ? 0 : p.setup_fee_cents
  return { subtotal, setup, total: subtotal + setup, setupWaived }
}

/** The stored plan's website details as the editor's draft (blank strings for empty fields). */
export function displayDraft(p: {
  name: string; description: string | null; isActive: boolean; publicVisible: boolean; displayOrder: number; highlightLabel: string | null
  audience: string | null; limitsLabel: string | null; ctaLabel: string | null
}): DisplayDraft {
  return {
    name: p.name, description: p.description ?? '', isActive: p.isActive, publicVisible: p.publicVisible, displayOrder: p.displayOrder,
    highlightLabel: p.highlightLabel ?? '', audience: p.audience ?? '', limitsLabel: p.limitsLabel ?? '', ctaLabel: p.ctaLabel ?? '',
  }
}

/** The body for the existing `updatePlan` action. */
export function updatePlanBody(code: string, d: DisplayDraft, websiteFeatures: { text: string; soon?: boolean }[]) {
  return { action: 'updatePlan', code, ...d, websiteFeatures }
}

type CatalogueLike = {
  code: string; name: string; orgType: 'developer' | 'channel_partner'; limitsLabel: string | null; audience: string | null; highlightLabel: string | null
  ctaLabel: string | null; websiteFeatures: { text: string; soon?: boolean }[]; current: StoredPrice | null
}
/** One plan as a website card. Amounts only when `showAmounts`; a "Talk to us" plan never has one. */
export function planView(p: CatalogueLike, showAmounts: boolean): PlanView {
  return {
    code: p.code, name: p.name, orgType: p.orgType, limits: p.limitsLabel, audience: p.audience, highlight: p.highlightLabel,
    cta: p.ctaLabel ?? 'Talk to us', features: p.websiteFeatures,
    price: showAmounts && p.current && p.current.pricing_model !== 'quote' ? p.current : null,
  }
}

/** "HYDFOUNDER20 · 20% off first annual invoice · 0/10 used" — the discount in one line. */
export function discountSummary(d: { code: string | null; kind: 'percent' | 'amount'; value: number; duration: 'once' | 'repeating' | 'forever'; periods: number | null; cycles: ('monthly' | 'annual')[]; redeemed: number; maxRedemptions: number | null }): string {
  const off = d.kind === 'percent' ? `${d.value}% off` : `₹${d.value.toLocaleString('en-IN')} off`
  const cyc = d.cycles.length === 1 ? `${d.cycles[0]} ` : ''
  const len = d.duration === 'once' ? `first ${cyc}invoice` : d.duration === 'repeating' ? `${d.periods} ${cyc}billing periods` : `every ${cyc}invoice`
  const used = `${d.redeemed}${d.maxRedemptions ? `/${d.maxRedemptions}` : ''} used`
  return [d.code ?? 'Automatic offer', `${off} ${len}`, used].join(' · ')
}
