// app/api/platform/pricing/route.ts — Console → Pricing (Platform Owner and platform admins, MFA-verified session):
// create a plan, change how it shows on the website, set its prices (a new version), the website price switch,
// and discounts. lib/dal/pricing-catalogue.ts checks the role again and writes the platform audit log.
import { NextResponse, type NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { staffActor } from '@/lib/platform/route-auth'
import { createPlan, saveDiscount, savePrices, savePricingSettings, setDiscountStatus, updatePlanDisplay } from '@/lib/dal/pricing-catalogue'
import { ANNUAL_MODES, PRICING_MODELS, cleanDiscountCode } from '@/lib/pricing/model'

const text = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => v || null)
const intOrNull = z.number().int().min(0).max(10_000_000).nullable()
const display = {
  name: z.string().trim().min(2).max(60), description: text(300), isActive: z.boolean(), publicVisible: z.boolean(),
  displayOrder: z.number().int().min(0).max(1000), highlightLabel: text(30), audience: text(120), limitsLabel: text(60), ctaLabel: text(30),
  websiteFeatures: z.array(z.object({ text: z.string().trim().max(160), soon: z.boolean().optional() })).max(20),
}
const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('createPlan'), code: z.string().trim().toLowerCase(), orgType: z.enum(['developer', 'channel_partner']), tier: z.enum(['starter', 'growth', 'enterprise', 'custom']), ...display }),
  z.object({ action: z.literal('updatePlan'), code: z.string(), ...display }),
  z.object({
    action: z.literal('savePrices'), code: z.string(),
    price: z.object({
      model: z.enum(PRICING_MODELS), monthlyRupees: z.number().min(0).max(100_000_000), perUserRupees: z.number().min(0).max(10_000_000),
      users: z.number().int(), annualMode: z.enum(ANNUAL_MODES), annualValue: z.number().min(0).max(1_000_000_000),
      monthlyOffered: z.boolean(), setupFeeRupees: z.number().min(0).max(100_000_000),
    }),
    limits: z.object({ maxProjects: intOrNull, maxUnits: intOrNull, maxLeads: intOrNull, trialDays: z.number().int().min(1).max(90).nullable(), features: z.array(z.string().trim().max(160)).max(30), changeNote: text(200) }),
  }),
  z.object({ action: z.literal('settings'), pricesPublished: z.boolean(), defaultCycle: z.enum(['monthly', 'annual']), footnote: text(300) }),
  z.object({
    action: z.literal('saveDiscount'), id: z.string().uuid().nullable(),
    discount: z.object({
      code: z.string().max(40).nullable(), name: z.string().trim().min(2).max(80), publicLabel: text(120), kind: z.enum(['percent', 'amount']), value: z.number().positive().max(100_000_000),
      planCodes: z.array(z.string().max(40)).max(50).nullable(), cycles: z.array(z.enum(['monthly', 'annual'])).min(1).max(2),
      duration: z.enum(['once', 'repeating', 'forever']), periods: z.number().int().nullable(), startsAt: z.string().datetime({ offset: true }).nullable(),
      endsAt: z.string().datetime({ offset: true }).nullable(), maxRedemptions: z.number().int().nullable(), showOnWebsite: z.boolean(),
    }),
  }),
  z.object({ action: z.literal('discountStatus'), id: z.string().uuid(), status: z.enum(['active', 'paused', 'archived']) }),
])

export async function POST(request: NextRequest) {
  const parsed = Action.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  const a = await staffActor('pricing')
  if (!a.success) return a.response
  const b = parsed.data
  const r = b.action === 'createPlan' ? await createPlan(a.db, a.actor, b)
    : b.action === 'updatePlan' ? await updatePlanDisplay(a.db, a.actor, b.code, b)
    : b.action === 'savePrices' ? await savePrices(a.db, a.actor, b.code, b.price, b.limits)
    : b.action === 'settings' ? await savePricingSettings(a.db, a.actor, b)
    : b.action === 'saveDiscount' ? await saveDiscount(a.db, a.actor, b.id, { ...b.discount, code: cleanDiscountCode(b.discount.code) })
    : await setDiscountStatus(a.db, a.actor, b.id, b.status)
  if (!r.success) return NextResponse.json({ error: r.error }, { status: r.status })
  // The public pricing page and the in-app billing page read the catalogue.
  revalidatePath('/pricing'); revalidatePath('/')
  return NextResponse.json({ ok: true, data: r.data })
}
