// app/(dashboard)/[orgSlug]/partners/page.tsx — Partners (revision brief P1.5): one place for channel partners.
// Developers get three tabs — Directory (their brokers, add a partner), Partner network (agencies on RE) and
// Registration links (each broker's no-login link, and the timestamped receipts of what they registered). Agencies see their partner network. Owners, admins and managers of a
// developer or an agency. Data is read on the server, shaped per side by lib/dal/partners.ts: a developer sees
// only what agencies registered with it; an agency sees only its own registrations and the projects shared with it.
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { PageShell } from '@/components/layout/PageShell'
import { PartnerNetworkView } from '@/components/partners/PartnerNetworkView'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { getPartnerCode, listPartnerships, listRegistrationsForAgency, listRegistrationsForDeveloper, listUnitRequests } from '@/lib/dal/partners'
import { AgencyUnitRequests, DeveloperUnitRequests } from '@/components/partners/UnitRequests'
import { canManagePartnerships, canRegisterOrReview } from '@/lib/partners/rules'
import { createServiceClient } from '@/lib/supabase/server'
import Link from 'next/link'
import { cn } from '@/lib/utils/cn'
import { getChannelPartners } from '@/lib/dal/sales'
import { PartnerDirectory } from '@/components/partners/PartnerDirectory'
import { RegistrationReceipts } from '@/components/partners/RegistrationReceipts'
import { getPartnerSettings, recentRegistrationReceipts } from '@/lib/dal/partner-settings'

export const metadata: Metadata = { title: 'Partners' }
export const dynamic = 'force-dynamic'

const TABS = [
  { id: 'directory', label: 'Directory' },
  { id: 'network', label: 'Partner network' },
  { id: 'links', label: 'Registration links' },
] as const

export default async function PartnersPage({ params, searchParams }: { params: Promise<{ orgSlug: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { orgSlug } = await params
  const wanted = (await searchParams).tab
  const { org, role } = await getVerifiedWorkspace(orgSlug)
  if (!canRegisterOrReview(role)) redirect(`/${orgSlug}`)
  const side = org.type === 'channel_partner' ? 'agency' : 'developer'
  const canManage = canManagePartnerships(role)

  const partnerships = await listPartnerships(org.id)
  if (side === 'developer') {
    const tab = TABS.find((t) => t.id === wanted)?.id ?? 'directory'
    const tabs = (
      <nav aria-label="Partners" className="mb-5 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link key={t.id} href={`/${orgSlug}/partners${t.id === 'directory' ? '' : `?tab=${t.id}`}`} aria-current={t.id === tab ? 'page' : undefined}
            className={cn('inline-flex min-h-9 items-center rounded-full border px-3.5 text-[13px] font-medium', t.id === tab ? 'border-brand bg-brand-light text-brand' : 'border-default bg-surface text-muted hover:bg-surface-hover')}>
            {t.label}
          </Link>
        ))}
      </nav>
    )
    if (tab !== 'network') {
      const links = tab === 'links'
      const [partners, settings, receipts] = await Promise.all([
        getChannelPartners(org.id), getPartnerSettings(org.id), links ? recentRegistrationReceipts(org.id) : Promise.resolve([]),
      ])
      return (
        <PageShell title="Partners" description="Your brokers and channel-partner agencies, and the links they register buyers with.">
          {tabs}
          <PartnerDirectory orgId={org.id} partners={partners} canManage={canManagePartnerships(role)} linksOnly={links} days={settings.attributionDays} />
          {links && <div className="mt-6"><RegistrationReceipts orgSlug={orgSlug} rows={receipts} days={settings.attributionDays} /></div>}
        </PageShell>
      )
    }
    const [{ data: projects }, registrations, unitRequests] = await Promise.all([
      createServiceClient().from('projects').select('id, name').eq('org_id', org.id).order('name'),
      listRegistrationsForDeveloper(org.id),
      listUnitRequests(org.id, 'developer'),
    ])
    return (
      <PageShell title="Partners" description="Agencies you work with on RE, the projects you share with them, and the buyers they register.">
        {tabs}
        <PartnerNetworkView orgId={org.id} orgSlug={orgSlug} side="developer" canManage={canManage} partnerships={partnerships}
          projects={projects ?? []} developerRegistrations={registrations} />
        <div className="mt-6"><DeveloperUnitRequests orgId={org.id} orgSlug={orgSlug} rows={unitRequests} /></div>
      </PageShell>
    )
  }
  const [code, registrations, unitRequests] = await Promise.all([getPartnerCode(org.id), listRegistrationsForAgency(org.id), listUnitRequests(org.id, 'agency')])
  return (
    <PageShell title="Partners" description="Developers you work with, the projects they share, and the buyers you have registered.">
      <PartnerNetworkView orgId={org.id} orgSlug={orgSlug} side="agency" canManage={canManage} partnerships={partnerships}
        partnerCode={code} agencyRegistrations={registrations} />
      <div className="mt-6"><AgencyUnitRequests orgId={org.id} rows={unitRequests} registrations={registrations} /></div>
    </PageShell>
  )
}
