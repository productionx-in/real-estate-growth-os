// app/platform/pricing/page.tsx — Console → Pricing: a status strip (public prices, default billing, price note, link
// to the live page), then three tabs: Plans (website order, show/hide, legacy plans folded away), Discounts & codes,
// and Website preview (the real /pricing cards). Platform Owner and platform admins edit; finance and sales managers
// can read. Writes go through /api/platform/pricing (unchanged): versioning, audit and RLS are as before.
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getConsoleAccess } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { can, type Actor, type Db, type StaffRole } from '@/lib/platform/portal'
import { listCatalogue, listDiscounts, pricingSettings } from '@/lib/dal/pricing-catalogue'
import { planView, type PricingView } from '@/lib/marketing/pricing-view'
import { FilterTabs, PageHeader } from '@/components/platform/ConsoleUI'
import { NewPlanForm, PricingStatusBar } from '@/components/platform/pricing/PricingForms'
import { PlansList } from '@/components/platform/pricing/PlansList'
import { DiscountManager } from '@/components/platform/pricing/DiscountManager'
import { WebsitePreview } from '@/components/platform/pricing/WebsitePreview'

export const metadata: Metadata = { title: 'Pricing' }
export const dynamic = 'force-dynamic'

const TABS = [{ id: 'plans', label: 'Plans' }, { id: 'discounts', label: 'Discounts & codes' }, { id: 'preview', label: 'Website preview' }] as const
type Tab = (typeof TABS)[number]['id']

export default async function PricingConsolePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  const role = access.role as StaffRole
  if (!can(role, 'pricingView')) notFound()
  const asked = (await searchParams).tab
  const tab: Tab = TABS.some((t) => t.id === asked) ? (asked as Tab) : 'plans'
  const db = createServiceClient() as unknown as Db
  const actor: Actor = { userId: access.userId, role }
  const [settings, plans, discounts] = await Promise.all([pricingSettings(db), listCatalogue(db, actor), listDiscounts(db, actor)])
  const canEdit = can(role, 'pricing')
  const all = plans ?? []
  const activeDiscounts = (discounts ?? []).filter((d) => d.status === 'active').length

  // The website shows active, visible plans that have a price version, in display order.
  const shown = all.filter((p) => p.isActive && p.publicVisible && p.current).sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name))
  const view = (amounts: boolean): PricingView => ({
    published: settings.pricesPublished, defaultCycle: settings.defaultCycle, footnote: settings.footnote, source: 'catalogue', offers: [],
    plans: shown.map((p) => planView(p, amounts)),
  })

  return (
    <div className="space-y-5">
      <PageHeader title="Pricing" description="Plans, prices and discounts for the website and in-app billing. Changing a price creates a new version: customers keep the price they bought. Every change is in the audit log."
      />
      <PricingStatusBar initial={settings} canEdit={canEdit} />
      <FilterTabs label="Pricing sections" tabs={TABS.map((t) => ({
        href: t.id === 'plans' ? '/platform/pricing' : `/platform/pricing?tab=${t.id}`, label: t.label, active: tab === t.id,
        count: t.id === 'plans' ? all.filter((p) => p.isActive && p.publicVisible).length : t.id === 'discounts' ? activeDiscounts : undefined,
      }))} />
      {tab === 'plans' && (
        <section className="space-y-3" aria-label="Plans">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] text-muted">Use the arrows to set the order on the website. Open a plan to change its prices, limits and card.</p>
            {canEdit && <NewPlanForm />}
          </div>
          <PlansList plans={all} canEdit={canEdit} />
        </section>
      )}
      {tab === 'discounts' && <DiscountManager initial={discounts ?? []} planCodes={all.map((p) => ({ code: p.code, name: p.name }))} canEdit={canEdit} />}
      {tab === 'preview' && <WebsitePreview live={view(settings.pricesPublished)} withPrices={view(true)} />}
    </div>
  )
}
