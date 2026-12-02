// app/(dashboard)/[orgSlug]/settings/sales/page.tsx — Settings → Sales structure (lib/sales/structure.ts, 20260096):
// whether the owner also works as a salesperson, whether the workspace is organised into teams, and the channel-partner
// attribution window (20260122). Owners and admins.
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { getSalesStructure, openLeadsHeldByOwners } from '@/lib/dal/sales-structure'
import { SettingsCard, SettingsHeader } from '@/components/settings/SettingsSection'
import { SalesStructureForm } from '@/components/settings/SalesStructureForm'
import { PartnerCreditForm } from '@/components/settings/PartnerCreditForm'
import { getPartnerSettings } from '@/lib/dal/partner-settings'

export const metadata: Metadata = { title: 'Sales structure · Settings' }
export const dynamic = 'force-dynamic'

export default async function SalesStructurePage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { org, isAdmin } = await getVerifiedWorkspace(orgSlug)
  if (!isAdmin) redirect(`/${orgSlug}/settings`)
  const [s, ownerOpenLeads, partners] = await Promise.all([getSalesStructure(org.id), openLeadsHeldByOwners(org.id), getPartnerSettings(org.id)])
  return (
    <div className="max-w-3xl space-y-4">
      <SettingsHeader title="Sales structure" scope="org" description="How your sales team is organised: who sells, who manages, and whether you work in teams." />
      <SettingsCard title="Roles in selling" description="Owners manage by default. Managers, team leads and sales executives receive leads.">
        <SalesStructureForm orgId={org.id} orgSlug={orgSlug} initial={s} ownerOpenLeads={ownerOpenLeads} />
      </SettingsCard>
      <SettingsCard title="Channel-partner credit" description="How long a buyer registered by a channel partner stays credited to them. Every registration gets a timestamped receipt.">
        <PartnerCreditForm orgId={org.id} initialDays={partners.attributionDays} />
      </SettingsCard>
    </div>
  )
}
