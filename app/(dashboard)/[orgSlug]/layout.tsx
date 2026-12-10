// app/(dashboard)/[orgSlug]/layout.tsx
// Org-scoped workspace shell: validates org membership and wraps workspace with Sidebar + Header
import { canTakeLeads } from '@/lib/sales/structure'
import { getSalesStructure } from '@/lib/dal/sales-structure'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { Sidebar } from '@/components/layout/Sidebar'
import { Header } from '@/components/layout/Header'
import { BottomNav } from '@/components/layout/BottomNav'
import { CommandPalette } from '@/components/layout/CommandPalette'
import { SupportBubble } from '@/components/support/SupportBubble'
import { RioProvider } from '@/components/rio/RioProvider'
import { RioMomentsHost } from '@/components/rio/RioMomentsHost'
import { WorkspaceStateBanner } from '@/components/layout/WorkspaceStateBanner'
import { BillingBanner } from '@/components/billing/BillingBanner'
import { billingHoldStatus } from '@/lib/billing/access'
import { SupportAccessBanner } from '@/components/support/SupportAccessBanner'
import { liveGrantsForOrg } from '@/lib/dal/support-access'
import { getModules, MODULES } from '@/lib/auth/entitlements'
import { ModuleGate } from '@/components/layout/ModuleGate'
import { DemoBanner } from '@/components/layout/DemoBanner'
import { PushAlertsPrompt } from '@/components/notifications/PushAlertsPrompt'
import { NavProgress } from '@/components/layout/NavProgress'
import { FreshAfterSave } from '@/components/layout/FreshAfterSave'
import { getWorkspaceSettings } from '@/lib/dal/workspace-settings'
import { hiddenByWorkspace } from '@/lib/settings/visibility'
import { WorkspacePrefsProvider } from '@/components/settings/WorkspacePrefs'
import { LiveAlerts } from '@/components/notifications/LiveAlerts'
import { Toaster } from '@/components/ui/toast'
import { createClient } from '@/lib/supabase/server'
import { readTwoStep, twoStepNeed } from '@/lib/auth/two-step'
import { MfaGate } from '@/components/platform/MfaGate'

interface OrgLayoutProps {
  children: React.ReactNode
  params: Promise<{ orgSlug: string }>
}

export default async function OrgLayout({ children, params }: OrgLayoutProps) {
  const { orgSlug } = await params
  const workspace = await getVerifiedWorkspace(orgSlug)
  // One round of independent lookups, not four in a row: each is a database call, and the shell waits for all of them.
  const [hold, modules, { inventory: inv, alerts, security, modules: visibility }, sales, twoStep] = await Promise.all([
    workspace.org.lifecycle_state === 'suspended'
      ? billingHoldStatus(workspace.org.id, workspace.profile.id) : Promise.resolve({ hold: false, canPay: false }),
    getModules(workspace.org.id),
    getWorkspaceSettings(workspace.org.id),
    getSalesStructure(workspace.org.id),
    createClient().then(readTwoStep),
  ])
  const disabledModules = Object.entries(modules).filter(([, on]) => !on).map(([m]) => m)
  // Two-step verification (lib/auth/two-step.ts): the code each session, or set-up when the workspace requires it.
  // The server refuses the same requests (lib/auth/tenant.ts); this is the screen that lets the person continue.
  const need = twoStepNeed(twoStep, security.requireTwoStep)
  if (need) {
    return (
      <div className="min-h-dvh bg-background">
        <MfaGate intro={need === 'enrol' ? `${workspace.org.name} requires two-step verification for everyone.` : 'Your account uses two-step verification.'} />
      </div>
    )
  }
  // Team structure off → no Teams link (it is not a module; nav.ts MODULE_OF_SEGMENT).
  // Modules the workspace's owners/admins hid (Settings → Modules, lib/settings/visibility.ts): off in navigation, the
  // command palette and the bottom bar; their pages show a "hidden" screen. Plan entitlements are applied first above.
  const hiddenModules = hiddenByWorkspace(visibility, modules)
  const navDisabled = [...disabledModules, ...hiddenModules, ...(sales.teamsEnabled ? [] : ['teams'])]
  const liveSupport = (await liveGrantsForOrg(workspace.org.id)).sort((a, b) => (b.expires_at ?? '').localeCompare(a.expires_at ?? ''))[0]

  return (
    <div className="flex h-dvh overflow-hidden bg-[var(--background)] print:block print:h-auto print:overflow-visible">
      <NavProgress />
      <FreshAfterSave />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-[13px] focus:font-medium focus:shadow-md">
        Skip to content
      </a>
      {/* App chrome is left out of printouts (MIS reports, documents): only the page content prints. */}
      <div className="contents print:hidden">
      <Sidebar
        orgName={workspace.org.name}
        orgSlug={workspace.org.slug}
        orgType={workspace.org.type}
        role={workspace.role}
        availableOrgs={workspace.availableOrgs}
        disabledModules={navDisabled}
      />
      </div>
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden print:block print:overflow-visible">
        <div className="contents print:hidden">
        <Header
          takesLeads={canTakeLeads(workspace.role, sales)}
          orgId={workspace.org.id}
          orgName={workspace.org.name}
          orgSlug={workspace.org.slug}
          orgType={workspace.org.type}
          role={workspace.role}
          user={workspace.user}
          profile={workspace.profile}
          availableOrgs={workspace.availableOrgs}
        />
        {workspace.org.is_demo && <DemoBanner kind="workspace" />}
        <WorkspaceStateBanner state={workspace.org.lifecycle_state} billingHold={hold.hold} canPay={hold.canPay} orgSlug={workspace.org.slug} />
        {workspace.isAdmin && <BillingBanner orgId={workspace.org.id} orgSlug={workspace.org.slug} />}
        {liveSupport?.expires_at && (
          <SupportAccessBanner orgSlug={workspace.org.slug} until={liveSupport.expires_at} emergency={liveSupport.emergency} canManage={workspace.isAdmin} />
        )}
        </div>
        {/* On phones, leave room for the tab bar (and the home indicator) below the content. */}
        {/* Bottom clearance so the last buttons on any page can scroll clear of Rio’s launcher (and the phone bottom bar). */}
        <main id="main" className="min-w-0 flex-1 overflow-x-clip overflow-y-auto pb-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom)+5rem)] md:pb-24 print:overflow-visible print:pb-0">
          {/* In the page flow (scrolls away with the content) rather than pinned above it, so it never covers the page. */}
          <div className="contents print:hidden"><PushAlertsPrompt /></div>
          <WorkspacePrefsProvider value={{ areaUnitBuilt: inv.areaUnitBuilt, areaUnitLand: inv.areaUnitLand, canDeleteInventory: workspace.isAdmin, canManageInventory: ['owner', 'admin', 'manager'].includes(workspace.role), statusLabels: inv.statusLabels, ownerSells: sales.ownerSells, teamsEnabled: sales.teamsEnabled }}><ModuleGate disabled={disabledModules} hidden={hiddenModules} canShow={workspace.isAdmin} orgSlug={workspace.org.slug} labels={{ ...MODULES }}>{children}</ModuleGate></WorkspacePrefsProvider>
        </main>
      </div>
      <div className="contents print:hidden">
      <RioProvider welcome>
      <Toaster />
      <LiveAlerts orgId={workspace.org.id} orgSlug={workspace.org.slug} settings={alerts} />
      <BottomNav orgSlug={workspace.org.slug} role={workspace.role} orgType={workspace.org.type} disabledModules={navDisabled} />
      <SupportBubble context="workspace" orgSlug={workspace.org.slug} orgName={workspace.org.name} role={workspace.role} />
      {/* Rio's welcome and daily greeting: workspace only, never on the website or sign-in pages. */}
      <RioMomentsHost orgId={workspace.org.id} orgSlug={workspace.org.slug} />
      <CommandPalette orgId={workspace.org.id} orgSlug={workspace.org.slug} role={workspace.role} orgType={workspace.org.type} disabledModules={navDisabled} />
      </RioProvider>
      </div>
    </div>
  )
}
