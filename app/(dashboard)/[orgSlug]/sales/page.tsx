// app/(dashboard)/[orgSlug]/sales/page.tsx
import { createServiceClient } from '@/lib/supabase/server'
import { allRows } from '@/lib/supabase/all-rows'
import { leadScopeOf } from '@/lib/auth/permissions'
import type { Metadata } from 'next'
import { PageShell } from '@/components/layout/PageShell'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { getSiteVisits, getBookings, getChannelPartners, getDeals, getActiveHolds } from '@/lib/dal/sales'
import { SalesOperationsView } from '@/components/sales/SalesOperationsView'

export const metadata: Metadata = { title: 'Sales & Channel Partner Operations' }
export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ orgSlug: string }>
  searchParams: Promise<{ tab?: string }>
}

export default async function SalesPage({ params, searchParams }: PageProps) {
  const { orgSlug } = await params
  const { tab } = await searchParams
  const { org, role } = await getVerifiedWorkspace(orgSlug)
  const db = createServiceClient()
  const seesAll = leadScopeOf(role) === 'all'

  const [siteVisits, bookings, partners, deals, leadRows, holds] = await Promise.all([
    getSiteVisits(org.id),
    getBookings(org.id),
    getChannelPartners(org.id),
    getDeals(org.id),
    // The pipeline counts every active lead by stage (from Leads), so the two never disagree. Whole-org figures,
    // so only for roles that see every lead.
    seesAll ? allRows<{ status: string }>((from, to) => db.from('leads').select('status').eq('org_id', org.id).range(from, to)) : Promise.resolve([]),
    getActiveHolds(org.id),
  ])
  const STAGE_OF: Record<string, string> = { new: 'enquiry', contacted: 'enquiry', qualified: 'enquiry', site_visit_scheduled: 'site_visit_scheduled', site_visited: 'site_visit_scheduled', negotiation: 'negotiation', booked: 'booked' }
  const leadCounts: Record<string, number> = {}
  for (const l of leadRows) { const st = STAGE_OF[l.status]; if (st) leadCounts[st] = (leadCounts[st] ?? 0) + 1 }

  return (
    <PageShell
      title="Sales & partners"
      description={`Manage site visits, bookings, channel partners, and pipeline for ${org.name}`}
    >
      <SalesOperationsView
        initialSiteVisits={siteVisits}
        initialBookings={bookings}
        initialHolds={holds}
        initialTab={tab === 'bookings' || tab === 'visits' || tab === 'partners' || tab === 'deals' ? tab : undefined}
        initialChannelPartners={partners}
        initialDeals={deals}
        orgName={org.name}
        orgSlug={org.slug}
        orgId={org.id}
        leadCounts={seesAll ? leadCounts : undefined}
      />
    </PageShell>
  )
}
