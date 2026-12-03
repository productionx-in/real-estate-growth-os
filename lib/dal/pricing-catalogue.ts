// lib/dal/pricing-catalogue.ts — reads and writes the plan catalogue, pricing settings and discounts (20260125).
// Console functions take the acting staff member and check the role again (lib/platform/portal.ts CAN.pricing);
// every write is recorded in platform_audit_logs. publicCatalogue() is what the website shows: visible plans with
// their current version, amounts only when prices are published.
import { createServiceClient } from '@/lib/supabase/server'
import { can, type Actor, type Db, type Result } from '@/lib/platform/portal'
import { toStoredPrice, type DiscountInput, type PriceInput, type StoredPrice, validateDiscount } from '@/lib/pricing/model'

const fail = (error: string, status = 400): Result<never> => ({ success: false, error, status })
async function audit(db: Db, actor: Actor, action: string, type: string, id: string, metadata: Record<string, unknown> = {}) {
  const { error } = await db.from('platform_audit_logs').insert({ actor_user_id: actor.userId, actor_role: actor.role, action, target_entity_type: type, target_entity_id: id, metadata })
  if (error) throw new Error(`audit failed: ${error.message}`)
}

export interface PlanFeature { text: string; soon?: boolean }
export interface CatalogueVersion extends StoredPrice {
  id: string; version: number; isCurrent: boolean; maxProjects: number | null; maxUnits: number | null; maxLeads: number | null
  trialDays: number | null; features: string[]; changeNote: string | null; createdAt: string; subscribers: number
}
export interface CataloguePlan {
  id: string; code: string; name: string; orgType: 'developer' | 'channel_partner'; tier: string; description: string | null; isActive: boolean
  publicVisible: boolean; displayOrder: number; highlightLabel: string | null; audience: string | null; limitsLabel: string | null
  ctaLabel: string | null; websiteFeatures: PlanFeature[]; current: CatalogueVersion | null
}
export interface PricingSettings { pricesPublished: boolean; defaultCycle: 'monthly' | 'annual'; footnote: string | null }

const VERSION_COLS = 'id, version_number, is_current, included_seats, max_projects, max_inventory_units, max_leads, trial_days, base_price_monthly_cents, base_price_annual_cents, additional_seat_price_cents, features, pricing_model, min_users, annual_pricing, annual_value, annual_seat_months, setup_fee_cents, setup_fee_waived_annual, change_note, created_at'
const PLAN_COLS = `id, code, name, target_org_type, tier, description, is_active, public_visible, display_order, highlight_label, audience, limits_label, cta_label, website_features, versions:subscription_plan_versions(${VERSION_COLS})`
const SYSTEM_PLANS = /^(trial_|developer_legacy|cp_legacy)/

type Row = Record<string, unknown>
function toVersion(v: Row, subscribers = 0): CatalogueVersion {
  const n = (k: string) => Number(v[k] ?? 0)
  return {
    id: v.id as string, version: n('version_number'), isCurrent: Boolean(v.is_current),
    pricing_model: (v.pricing_model as StoredPrice['pricing_model']) ?? 'package', included_seats: n('included_seats'),
    min_users: (v.min_users as number | null) ?? null, monthly_cents: n('base_price_monthly_cents'), annual_cents: n('base_price_annual_cents'),
    seat_cents: n('additional_seat_price_cents'), annual_pricing: (v.annual_pricing as StoredPrice['annual_pricing']) ?? 'explicit',
    annual_value: v.annual_value === null || v.annual_value === undefined ? null : Number(v.annual_value),
    annual_seat_months: Number(v.annual_seat_months ?? 10), setup_fee_cents: n('setup_fee_cents'), setup_fee_waived_annual: Boolean(v.setup_fee_waived_annual),
    maxProjects: (v.max_projects as number | null) ?? null, maxUnits: (v.max_inventory_units as number | null) ?? null,
    maxLeads: (v.max_leads as number | null) ?? null, trialDays: (v.trial_days as number | null) ?? null,
    features: Array.isArray(v.features) ? (v.features as unknown[]).map(String) : [], changeNote: (v.change_note as string | null) ?? null,
    createdAt: v.created_at as string, subscribers,
  }
}
function toPlan(p: Row): CataloguePlan {
  const versions = (p.versions as Row[] | null) ?? []
  const cur = versions.find((v) => v.is_current)
  return {
    id: p.id as string, code: p.code as string, name: p.name as string, orgType: p.target_org_type as CataloguePlan['orgType'], tier: (p.tier as string) ?? 'starter',
    description: (p.description as string | null) ?? null, isActive: Boolean(p.is_active), publicVisible: Boolean(p.public_visible),
    displayOrder: Number(p.display_order ?? 100), highlightLabel: (p.highlight_label as string | null) ?? null, audience: (p.audience as string | null) ?? null,
    limitsLabel: (p.limits_label as string | null) ?? null, ctaLabel: (p.cta_label as string | null) ?? null,
    websiteFeatures: Array.isArray(p.website_features) ? (p.website_features as PlanFeature[]) : [], current: cur ? toVersion(cur) : null,
  }
}

// ── Reads ──────────────────────────────────────────────────────────────────────────────────────
export async function pricingSettings(db: Db = createServiceClient() as unknown as Db): Promise<PricingSettings> {
  const { data } = await db.from('pricing_settings').select('prices_published, default_cycle, footnote').eq('id', 1).maybeSingle()
  return { pricesPublished: Boolean(data?.prices_published), defaultCycle: data?.default_cycle === 'monthly' ? 'monthly' : 'annual', footnote: data?.footnote ?? null }
}

export async function listCatalogue(db: Db, actor: Actor, opts: { includeSystem?: boolean } = {}): Promise<CataloguePlan[] | null> {
  if (!can(actor.role, 'pricingView')) return null
  const { data } = await db.from('subscription_plans').select(PLAN_COLS).order('display_order').order('code')
  return ((data ?? []) as Row[]).map(toPlan).filter((p) => opts.includeSystem || !SYSTEM_PLANS.test(p.code))
}

export async function getPlanWithHistory(db: Db, actor: Actor, code: string): Promise<{ plan: CataloguePlan; versions: CatalogueVersion[] } | null> {
  if (!can(actor.role, 'pricingView')) return null
  const { data } = await db.from('subscription_plans').select(PLAN_COLS).eq('code', code).maybeSingle()
  if (!data) return null
  const plan = toPlan(data as Row)
  const raw = ((data as Row).versions as Row[] | null) ?? []
  const ids = raw.map((v) => v.id as string)
  const { data: subs } = ids.length ? await db.from('org_subscriptions').select('plan_version_id').in('plan_version_id', ids) : { data: [] }
  const count = new Map<string, number>()
  for (const s of (subs ?? []) as { plan_version_id: string }[]) count.set(s.plan_version_id, (count.get(s.plan_version_id) ?? 0) + 1)
  const versions = raw.map((v) => toVersion(v, count.get(v.id as string) ?? 0)).sort((a, b) => b.version - a.version)
  return { plan, versions }
}

/** The website's plans: visible, active, with the current version. No staff check: public data only. */
export async function publicCatalogue(): Promise<{ settings: PricingSettings; plans: CataloguePlan[] } | null> {
  try {
    const db = createServiceClient() as unknown as Db
    const [settings, { data, error }] = await Promise.all([
      pricingSettings(db),
      db.from('subscription_plans').select(PLAN_COLS).eq('public_visible', true).eq('is_active', true).order('display_order'),
    ])
    if (error) return null
    return { settings, plans: ((data ?? []) as Row[]).map(toPlan).filter((p) => p.current) }
  } catch { return null }
}

// ── Plan writes ────────────────────────────────────────────────────────────────────────────────
export interface PlanDisplayInput {
  name: string; description: string | null; isActive: boolean; publicVisible: boolean; displayOrder: number
  highlightLabel: string | null; audience: string | null; limitsLabel: string | null; ctaLabel: string | null; websiteFeatures: PlanFeature[]
}

/** Codes workspace provisioning reads as tier names (provision_organisation_atomic); a catalogue plan can't use them. */
export const RESERVED_PLAN_CODE = /^(free|starter|growth|enterprise|custom)(_(developer|channel_partner))?$/

export async function createPlan(db: Db, actor: Actor, i: { code: string; orgType: 'developer' | 'channel_partner' } & PlanDisplayInput): Promise<Result<{ code: string }>> {
  if (!can(actor.role, 'pricing')) return fail('Only the Platform Owner and platform admins can change pricing.', 403)
  if (!/^[a-z0-9][a-z0-9_]{1,39}$/.test(i.code) || SYSTEM_PLANS.test(i.code)) return fail('Plan codes are 2–40 lower-case letters, numbers or _ (and not trial_/legacy).')
  if (RESERVED_PLAN_CODE.test(i.code)) return fail('That code is reserved for workspace provisioning — add a word, e.g. growth_2027.')
  // The plan's tier is its own code, so it can never make provisioning-by-tier ambiguous.
  const { data, error } = await db.from('subscription_plans').insert({
    code: i.code, target_org_type: i.orgType, tier: i.code, ...displayRow(i), updated_by: actor.userId,
  }).select('id').single()
  if (error) return fail(/duplicate|unique/i.test(error.message) ? 'A plan with that code already exists.' : 'Could not create the plan.')
  // Starts as "talk to us" until prices are set.
  const v = await db.rpc('save_plan_version', { p_plan_id: data.id, p_actor: actor.userId, v: { included_seats: 1, monthly_cents: 0, annual_cents: 0, seat_cents: 0, pricing_model: 'quote', annual_pricing: 'none', change_note: 'Created' } })
  if (v.error) return fail('The plan was created but its first version could not be saved.', 500)
  await audit(db, actor, 'pricing.plan_created', 'subscription_plans', data.id as string, { code: i.code, orgType: i.orgType })
  return { success: true, data: { code: i.code } }
}

function displayRow(i: PlanDisplayInput) {
  return {
    name: i.name.trim(), description: i.description?.trim() || null, is_active: i.isActive, public_visible: i.publicVisible,
    display_order: i.displayOrder, highlight_label: i.highlightLabel?.trim() || null, audience: i.audience?.trim() || null,
    limits_label: i.limitsLabel?.trim() || null, cta_label: i.ctaLabel?.trim() || null,
    website_features: i.websiteFeatures.filter((f) => f.text.trim()).map((f) => ({ text: f.text.trim(), ...(f.soon ? { soon: true } : {}) })),
  }
}

export async function updatePlanDisplay(db: Db, actor: Actor, code: string, i: PlanDisplayInput): Promise<Result<null>> {
  if (!can(actor.role, 'pricing')) return fail('Only the Platform Owner and platform admins can change pricing.', 403)
  const { data: before } = await db.from('subscription_plans').select('id, name, public_visible, is_active, display_order').eq('code', code).maybeSingle()
  if (!before) return fail('No such plan.', 404)
  const { error } = await db.from('subscription_plans').update({ ...displayRow(i), updated_by: actor.userId, updated_at: new Date().toISOString() }).eq('code', code)
  if (error) return fail('Could not save the plan.')
  await audit(db, actor, 'pricing.plan_updated', 'subscription_plans', before.id as string, { code, before, after: { name: i.name, public_visible: i.publicVisible, is_active: i.isActive, display_order: i.displayOrder } })
  return { success: true, data: null }
}

export interface VersionLimits { maxProjects: number | null; maxUnits: number | null; maxLeads: number | null; trialDays: number | null; features: string[]; changeNote: string | null }

/** New prices = a new version. Customers on older versions keep what they bought. */
export async function savePrices(db: Db, actor: Actor, code: string, price: PriceInput, limits: VersionLimits): Promise<Result<{ version: number }>> {
  if (!can(actor.role, 'pricing')) return fail('Only the Platform Owner and platform admins can change pricing.', 403)
  const r = toStoredPrice(price)
  if (!r.ok) return fail(r.error)
  const { data: plan } = await db.from('subscription_plans').select('id').eq('code', code).maybeSingle()
  if (!plan) return fail('No such plan.', 404)
  const p = r.price
  const { data: vid, error } = await db.rpc('save_plan_version', { p_plan_id: plan.id, p_actor: actor.userId, v: {
    included_seats: p.included_seats, min_users: p.min_users ?? '', monthly_cents: p.monthly_cents, annual_cents: p.annual_cents, seat_cents: p.seat_cents,
    pricing_model: p.pricing_model, annual_pricing: p.annual_pricing, annual_value: p.annual_value ?? '', annual_seat_months: p.annual_seat_months,
    setup_fee_cents: p.setup_fee_cents, setup_fee_waived_annual: Boolean(p.setup_fee_waived_annual), max_projects: limits.maxProjects ?? '', max_inventory_units: limits.maxUnits ?? '', max_leads: limits.maxLeads ?? '',
    trial_days: limits.trialDays ?? '', features: limits.features.filter(Boolean), change_note: limits.changeNote ?? '',
  } })
  if (error || !vid) return fail('Could not save the prices.', 500)
  const { data: v } = await db.from('subscription_plan_versions').select('version_number').eq('id', vid).single()
  await audit(db, actor, 'pricing.prices_saved', 'subscription_plan_versions', vid as string, { code, version: v?.version_number, price: p, limits })
  return { success: true, data: { version: Number(v?.version_number ?? 0) } }
}

export async function savePricingSettings(db: Db, actor: Actor, s: PricingSettings): Promise<Result<null>> {
  if (!can(actor.role, 'pricing')) return fail('Only the Platform Owner and platform admins can change pricing.', 403)
  const before = await pricingSettings(db)
  const { error } = await db.from('pricing_settings').upsert({ id: 1, prices_published: s.pricesPublished, default_cycle: s.defaultCycle, footnote: s.footnote?.trim() || null, updated_by: actor.userId, updated_at: new Date().toISOString() })
  if (error) return fail('Could not save the settings.')
  await audit(db, actor, 'pricing.settings_saved', 'pricing_settings', '1', { before, after: s })
  return { success: true, data: null }
}

// ── Discounts ──────────────────────────────────────────────────────────────────────────────────
export interface Discount extends DiscountInput { id: string; status: 'active' | 'paused' | 'archived'; redeemed: number; createdAt: string }

function toDiscount(r: Row): Discount {
  return {
    id: r.id as string, code: (r.code as string | null) ?? null, name: r.name as string, publicLabel: (r.public_label as string | null) ?? null,
    kind: r.kind as Discount['kind'], value: r.kind === 'percent' ? Number(r.percent_off) : Number(r.amount_off_cents) / 100,
    planCodes: (r.plan_codes as string[] | null) ?? null, cycles: (r.cycles as Discount['cycles']) ?? ['monthly', 'annual'],
    duration: r.duration as Discount['duration'], periods: (r.duration_periods as number | null) ?? null,
    startsAt: (r.starts_at as string | null) ?? null, endsAt: (r.ends_at as string | null) ?? null, maxRedemptions: (r.max_redemptions as number | null) ?? null,
    showOnWebsite: Boolean(r.show_on_website), status: r.status as Discount['status'], redeemed: Number(r.redeemed_count ?? 0), createdAt: r.created_at as string,
  }
}
function discountRow(d: DiscountInput) {
  return {
    code: d.code, name: d.name.trim(), public_label: d.publicLabel?.trim() || null, kind: d.kind,
    percent_off: d.kind === 'percent' ? d.value : null, amount_off_cents: d.kind === 'amount' ? Math.round(d.value * 100) : null,
    plan_codes: d.planCodes && d.planCodes.length ? d.planCodes : null, cycles: d.cycles, duration: d.duration,
    duration_periods: d.duration === 'repeating' ? d.periods : null, starts_at: d.startsAt, ends_at: d.endsAt,
    max_redemptions: d.maxRedemptions, show_on_website: d.showOnWebsite,
  }
}

export async function listDiscounts(db: Db, actor: Actor): Promise<Discount[] | null> {
  if (!can(actor.role, 'pricingView')) return null
  const { data } = await db.from('pricing_discounts').select('*').neq('status', 'archived').order('created_at', { ascending: false })
  return ((data ?? []) as Row[]).map(toDiscount)
}

export async function saveDiscount(db: Db, actor: Actor, id: string | null, d: DiscountInput): Promise<Result<{ id: string }>> {
  if (!can(actor.role, 'pricing')) return fail('Only the Platform Owner and platform admins can change pricing.', 403)
  const problem = validateDiscount(d)
  if (problem) return fail(problem)
  const row = { ...discountRow(d), updated_by: actor.userId, updated_at: new Date().toISOString() }
  const q = id ? db.from('pricing_discounts').update(row).eq('id', id).select('id').single() : db.from('pricing_discounts').insert({ ...row, created_by: actor.userId }).select('id').single()
  const { data, error } = await q
  if (error || !data) return fail(/duplicate|unique/i.test(error?.message ?? '') ? 'That code is already used by another discount.' : 'Could not save the discount.')
  await audit(db, actor, id ? 'pricing.discount_updated' : 'pricing.discount_created', 'pricing_discounts', data.id as string, { ...row })
  return { success: true, data: { id: data.id as string } }
}

export async function setDiscountStatus(db: Db, actor: Actor, id: string, status: Discount['status']): Promise<Result<null>> {
  if (!can(actor.role, 'pricing')) return fail('Only the Platform Owner and platform admins can change pricing.', 403)
  const { data, error } = await db.from('pricing_discounts').update({ status, updated_by: actor.userId, updated_at: new Date().toISOString() }).eq('id', id).select('id, code, name').maybeSingle()
  if (error || !data) return fail('Could not update the discount.', error ? 500 : 404)
  await audit(db, actor, `pricing.discount_${status}`, 'pricing_discounts', id, { code: data.code, name: data.name })
  return { success: true, data: null }
}

/** Offers the website may mention (active, flagged for the website, inside their dates). */
export async function websiteOffers(): Promise<{ label: string; code: string | null; planCodes: string[] | null; cycles: ('monthly' | 'annual')[] }[]> {
  try {
    const now = new Date().toISOString()
    const { data } = await (createServiceClient() as unknown as Db).from('pricing_discounts').select('public_label, name, code, plan_codes, cycles, starts_at, ends_at, max_redemptions, redeemed_count')
      .eq('status', 'active').eq('show_on_website', true)
    return ((data ?? []) as Row[])
      .filter((r) => (!r.starts_at || (r.starts_at as string) <= now) && (!r.ends_at || (r.ends_at as string) > now) && (r.max_redemptions === null || Number(r.redeemed_count) < Number(r.max_redemptions)))
      .map((r) => ({ label: (r.public_label as string | null) || (r.name as string), code: (r.code as string | null) ?? null, planCodes: (r.plan_codes as string[] | null) ?? null, cycles: (r.cycles as ('monthly' | 'annual')[]) ?? ['monthly', 'annual'] }))
  } catch { return [] }
}
