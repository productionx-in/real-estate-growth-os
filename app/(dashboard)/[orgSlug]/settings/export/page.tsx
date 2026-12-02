// app/(dashboard)/[orgSlug]/settings/export/page.tsx — Your company → Data export: the owner downloads everything
// in the workspace (ZIP of CSV + JSON). Admins see who can do it; nobody else reaches the page. The API checks again.
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { canExportWorkspace } from '@/lib/auth/permissions'
import { EXPORT_TABLES } from '@/lib/export/workspace'
import { SettingsCard, SettingsHeader } from '@/components/settings/SettingsSection'
import { WorkspaceExportForm } from '@/components/settings/WorkspaceExportForm'
import { Alert } from '@/components/ui'

export const metadata: Metadata = { title: 'Data export · Settings' }
export const dynamic = 'force-dynamic'

export default async function DataExportPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { org, role, isAdmin } = await getVerifiedWorkspace(orgSlug)
  if (!isAdmin) redirect(`/${orgSlug}/settings`)
  const owner = canExportWorkspace(role)
  return (
    <div className="max-w-3xl space-y-4">
      <SettingsHeader title="Data export" scope="org" description="Download a complete backup of your workspace: every lead, project, unit, booking, visit and partner record." />
      <SettingsCard title="Full workspace backup" description="A ZIP file with each record type as CSV (for Excel or Google Sheets) and JSON (exact values). The download link works for 10 minutes; you can export three times a day. Each export is recorded in the audit log.">
        {owner ? <WorkspaceExportForm orgId={org.id} /> : <Alert tone="info">Only the workspace owner can export everything. To export a filtered list of leads, use Export on the Leads page.</Alert>}
      </SettingsCard>
      <SettingsCard title="What’s included" description="Passwords, API keys, integration and webhook credentials, calendar feed links, invitation links and buyer share links are never included. Uploaded files (photos, PDFs) aren’t either; their details are.">
        <ul className="grid gap-x-6 gap-y-1 text-[13px] text-muted sm:grid-cols-2">
          {EXPORT_TABLES.map((t) => <li key={t.file}>{t.label}</li>)}
          <li>Team members and roles</li>
        </ul>
      </SettingsCard>
    </div>
  )
}
