// app/platform/pricing/page.tsx — Console → Pricing: the website price switch, every plan with its pricing model and
// current price, and discounts. Platform Owner and platform admins edit; finance and sales managers can read.
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getConsoleAccess } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { can, type Actor, type Db, type StaffRole } from '@/lib/platform/portal'
import { listCatalogue, listDiscounts, pricingSettings } from '@/lib/dal/pricing-catalogue'
import { MODEL_LABEL, describePrice } from '@/lib/pricing/model'
import { Badge } from '@/components/ui'
import { PageHeader, TableCard, Td, Th } from '@/components/platform/ConsoleUI'
import { PricingSettingsForm, NewPlanForm } from '@/components/platform/pricing/PricingForms'
import { DiscountManager } from '@/components/platform/pricing/DiscountManager'

export const metadata: Metadata = { title: 'Pricing' }
export const dynamic = 'force-dynamic'

export default async function PricingConsolePage() {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  const role = access.role as StaffRole
  if (!can(role, 'pricingView')) notFound()
  const db = createServiceClient() as unknown as Db
  const actor: Actor = { userId: access.userId, role }
  const [settings, plans, discounts] = await Promise.all([pricingSettings(db), listCatalogue(db, actor), listDiscounts(db, actor)])
  const canEdit = can(role, 'pricing')
  return (
    <div className="space-y-6">
      <PageHeader title="Pricing" description="Plans, prices and discounts for the website and in-app billing. Changing a price creates a new version: customers keep the price they bought; new purchases use the new one. Every change is in the audit log." />
      <PricingSettingsForm initial={settings} canEdit={canEdit} />
      <section className="space-y-3" aria-labelledby="plans-h">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="plans-h" className="text-[15px] font-semibold">Plans</h2>
          {canEdit && <NewPlanForm />}
        </div>
        <TableCard minWidth={900}>
          <thead><tr><Th>Plan</Th><Th>For</Th><Th>Pricing model</Th><Th>Current price</Th><Th>Website</Th><Th>Version</Th><Th /></tr></thead>
          <tbody>
            {(plans ?? []).map((p) => (
              <tr key={p.id}>
                <Td><span className="font-medium">{p.name}</span><span className="ml-2 font-mono text-[12px] text-subtle">{p.code}</span>{!p.isActive && <Badge tone="neutral" className="ml-2">Inactive</Badge>}</Td>
                <Td>{p.orgType === 'developer' ? 'Developers' : 'Agencies'}</Td>
                <Td>{p.current ? MODEL_LABEL[p.current.pricing_model].label : '—'}</Td>
                <Td className="text-[13px]">{p.current ? describePrice(p.current) : '—'}</Td>
                <Td>{p.publicVisible ? <Badge tone="success">Shown · #{p.displayOrder}</Badge> : <Badge tone="neutral">Hidden</Badge>}</Td>
                <Td>v{p.current?.version ?? '—'}</Td>
                <Td><Link href={`/platform/pricing/${p.code}`} className="font-medium text-brand hover:underline">{canEdit ? 'Edit' : 'View'}</Link></Td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      </section>
      <DiscountManager initial={discounts ?? []} planCodes={(plans ?? []).map((p) => ({ code: p.code, name: p.name }))} canEdit={canEdit} />
    </div>
  )
}
