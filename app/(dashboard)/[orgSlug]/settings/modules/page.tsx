// app/(dashboard)/[orgSlug]/settings/modules/page.tsx — Settings → Modules (#53): owners and admins hide modules their
// team doesn't use (lib/settings/visibility.ts). What the plan includes is set by RE (lib/auth/entitlements.ts) and is
// shown here but can't be changed; permissions and every server check are untouched.
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { getWorkspaceSettings } from '@/lib/dal/workspace-settings'
import { getModules } from '@/lib/auth/entitlements'
import { SettingsCard, SettingsHeader } from '@/components/settings/SettingsSection'
import { ModuleVisibilityForm } from '@/components/settings/ModuleVisibilityForm'

export const metadata: Metadata = { title: 'Modules · Settings' }
export const dynamic = 'force-dynamic'

export default async function ModuleSettingsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { org, isAdmin } = await getVerifiedWorkspace(orgSlug)
  if (!isAdmin) redirect(`/${orgSlug}/settings`)
  const [settings, plan] = await Promise.all([getWorkspaceSettings(org.id), getModules(org.id)])
  return (
    <div className="max-w-3xl space-y-4">
      <SettingsHeader title="Modules" scope="org" description="Hide parts of RE your team doesn’t use, for a simpler app." />
      <SettingsCard title="Show in the app" description="Hiding removes a module from menus, search and the bottom bar for everyone in this workspace. Your data is kept, automatic work (lead routing, reminders, connected sources) keeps running, and showing it again brings everything back. Permissions don't change.">
        <ModuleVisibilityForm orgId={org.id} plan={{ ...plan }} initialHidden={settings.modules.hidden} />
      </SettingsCard>
    </div>
  )
}
