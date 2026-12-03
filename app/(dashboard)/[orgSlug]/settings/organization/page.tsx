// app/(dashboard)/[orgSlug]/settings/organization/page.tsx — the organisation's own details. Owners and admins.
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { SettingsCard, SettingsHeader } from '@/components/settings/SettingsSection'
import { getResearchConsent } from '@/lib/dal/research-consent'
import { ResearchConsentSwitch } from '@/components/settings/ResearchConsentSwitch'

export const metadata: Metadata = { title: 'Organisation · Settings' }
export const dynamic = 'force-dynamic'

const ORG_TYPE: Record<string, { label: string; hint: string }> = {
  developer: { label: 'Developer / builder', hint: 'You build and sell your own projects.' },
  channel_partner: { label: 'Channel partner / agency', hint: 'You sell developers’ projects for commission.' },
}

export default async function OrganizationSettingsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { org, isAdmin, role } = await getVerifiedWorkspace(orgSlug)
  if (!isAdmin) redirect(`/${orgSlug}/settings`)
  const research = await getResearchConsent(org.id)
  const fmt = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
  const type = ORG_TYPE[org.type] ?? { label: org.type, hint: '' }
  const row = (label: string, value: React.ReactNode, hint?: string) => (
    <div className="grid gap-1 py-2.5 sm:grid-cols-[12rem_1fr]">
      <dt className="text-[12px] font-medium text-muted">{label}</dt>
      <dd className="text-[13px] text-foreground">{value}{hint && <span className="block text-[12px] text-muted">{hint}</span>}</dd>
    </div>
  )
  return (
    <div className="max-w-3xl space-y-4">
      <SettingsHeader title="Organisation" scope="org" description="Your workspace’s name, type of business and address." />
      <SettingsCard title="Details">
        <dl className="divide-y divide-[var(--border)]">
          {row('Name', <span className="font-semibold">{org.name}</span>, 'To rename the workspace, contact RE support.')}
          {row('Type of business', type.label, type.hint)}
          {row('Workspace address', <span className="font-mono">/{org.slug}</span>)}
          {row('Plan', <span className="capitalize">{org.plan ?? '—'}</span>)}
          {org.created_at && row('Created', new Date(org.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }))}
        </dl>
      </SettingsCard>
      <SettingsCard id="research" title="Research data sharing"
        description="Help Production X study the market — which sources, budgets and corridors buyers ask for — using anonymised lead details from this workspace.">
        <div className="space-y-3 text-[13px]">
          <ul className="list-disc space-y-1 pl-5 text-[12px] text-muted">
            <li>Shared: lead source, property type, BHK, area and budget bands, facing, corridor and city, stage, first-response time, site-visit status and the date.</li>
            <li>Never shared: buyer names, phone numbers, e-mail addresses, notes, documents or anything that identifies a person. A corridor or city with fewer than 5 leads is shown only as “Other”.</li>
            <li>Sharing starts only when you switch it on <em>and</em> Production X has recorded your signed research agreement. Switching it off stops it at once.</li>
          </ul>
          {role === 'owner'
            ? <ResearchConsentSwitch orgId={org.id} on={research.optIn} />
            : <p className="text-[12px] text-muted">Only the workspace owner can change this. Currently {research.optIn ? 'on' : 'off'}.</p>}
          <dl className="divide-y divide-[var(--border)]">
            {row('Your choice', research.optIn ? `On${research.optInAt ? ` since ${fmt(research.optInAt)}` : ''}` : 'Off')}
            {row('Signed agreement', research.agreementRef ? `Recorded${research.agreementAt ? ` on ${fmt(research.agreementAt)}` : ''} (${research.agreementRef})` : 'Not recorded yet')}
            {row('Status', research.active ? 'Sharing anonymised data' : 'Not sharing', research.active ? undefined : 'Both your choice and the signed agreement are needed.')}
          </dl>
        </div>
      </SettingsCard>
    </div>
  )
}
