// lib/marketing/pricing-view.ts — what /pricing shows: the plan catalogue set in Console → Pricing (20260125), or the
// built-in plans (lib/marketing/pricing.ts) if the catalogue can't be read. Amounts only when the console's
// "Show amounts on the website" is on; a "Talk to us" plan never shows one.
import { publicCatalogue, websiteOffers } from '@/lib/dal/pricing-catalogue'
import { AGENCY_PLAN, PUBLIC_PLANS } from '@/lib/marketing/pricing'
import type { StoredPrice } from '@/lib/pricing/model'
export { planView } from '@/lib/pricing/studio'

export interface PlanView {
  code: string; name: string; orgType: 'developer' | 'channel_partner'; limits: string | null; audience: string | null
  highlight: string | null; cta: string; features: { text: string; soon?: boolean }[]; price: StoredPrice | null
}
export interface PricingView { published: boolean; defaultCycle: 'monthly' | 'annual'; footnote: string | null; plans: PlanView[]; offers: { label: string; planCodes: string[] | null; cycles: ('monthly' | 'annual')[] }[]; source: 'catalogue' | 'built-in' }

export function builtInView(): PricingView {
  return {
    published: false, defaultCycle: 'annual', footnote: null, source: 'built-in', offers: [],
    plans: [...PUBLIC_PLANS, AGENCY_PLAN].map((p) => ({
      code: p.id, name: p.name, orgType: p.companyType, limits: p.limits, audience: p.audience, highlight: p.highlight ? 'Recommended' : null,
      cta: p.cta, features: p.features, price: null,
    })),
  }
}

export async function pricingView(): Promise<PricingView> {
  const c = await publicCatalogue()
  if (!c || c.plans.length === 0) return builtInView()
  const offers = c.settings.pricesPublished ? (await websiteOffers()).map((o) => ({ label: o.label, planCodes: o.planCodes, cycles: o.cycles })) : []
  return {
    published: c.settings.pricesPublished, defaultCycle: c.settings.defaultCycle, footnote: c.settings.footnote, source: 'catalogue', offers,
    plans: c.plans.map((p) => ({
      code: p.code, name: p.name, orgType: p.orgType, limits: p.limitsLabel, audience: p.audience, highlight: p.highlightLabel,
      cta: p.ctaLabel ?? 'Talk to us', features: p.websiteFeatures,
      price: c.settings.pricesPublished && p.current && p.current.pricing_model !== 'quote' ? p.current : null,
    })),
  }
}
