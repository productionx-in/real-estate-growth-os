// app/platform/layout.tsx — RE internal console. Platform staff only, MFA-verified session on every screen.
// Shows customer workspace metadata; customer business data only through a support grant.
import { FreshAfterSave } from '@/components/layout/FreshAfterSave'
import { Toaster } from '@/components/ui/toast'
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { getConsoleAccess, PLATFORM_AUDIT_READERS } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { can, consoleNavCounts, ROLE_LABEL, type Db, type StaffRole } from '@/lib/platform/portal'
import { MfaGate } from '@/components/platform/MfaGate'
import { ConsoleShell, type ConsoleNavGroup } from '@/components/platform/ConsoleShell'
import { researchAccess } from '@/lib/dal/research'
import { countNewImportRequests } from '@/lib/import/project-requests'
import { countNewMapRequests } from '@/lib/plots/map-requests'

export const metadata: Metadata = { title: { template: '%s | RE console', default: 'RE console' }, robots: { index: false } }
export const dynamic = 'force-dynamic'

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const access = await getConsoleAccess()
  if (access.state === 'signed_out') redirect('/login?redirectTo=/platform')
  // Not staff: behave as if the console does not exist.
  if (access.state === 'not_staff') notFound()

  const role = access.role as StaffRole
  const roleLabel = ROLE_LABEL[role] ?? access.role
  if (access.state === 'mfa_required') {
    return <ConsoleShell groups={[]} userLabel="RE staff" roleLabel={roleLabel}><MfaGate /></ConsoleShell>
  }

  const navDb = createServiceClient() as unknown as Db
  const [counts, research, newImports, newMaps] = await Promise.all([
    consoleNavCounts(navDb, { userId: access.userId, role }),
    researchAccess(navDb, { userId: access.userId, role }),
    can(role, 'importRequests') ? countNewImportRequests(navDb) : Promise.resolve(0),
    can(role, 'plotMapSetup') ? countNewMapRequests(navDb) : Promise.resolve(0),
  ])
  const groups: ConsoleNavGroup[] = [
    { label: 'Overview', items: [{ href: '/platform', label: 'Dashboard', icon: 'dashboard' as const }] },
    {
      label: 'Customers',
      items: [
        ...(can(role, 'organisations') ? [{ href: '/platform/organisations', label: 'Organisations', icon: 'organisations' as const }] : []),
        ...(research.view ? [{ href: '/platform/research', label: 'Research & client data', icon: 'research' as const }] : []),
        ...(role === 'super_admin' ? [{ href: '/platform/provision', label: 'Provision customer', icon: 'provision' as const }] : []),
        ...(['super_admin', 'finance_admin', 'auditor'].includes(role) ? [{ href: '/platform/payments', label: 'Payments', icon: 'payments' as const }] : []),
      ],
    },
    {
      label: 'Work',
      items: [
        ...(can(role, 'salesRead') ? [counts.newRequests
          ? { href: '/platform/sales?stage=new', label: 'Sales pipeline', icon: 'sales' as const, badge: counts.newRequests, badgeTone: 'alert' as const }
          : { href: '/platform/sales', label: 'Sales pipeline', icon: 'sales' as const, badge: counts.followUps, badgeTone: 'info' as const }] : []),
        ...(can(role, 'website') ? [{ href: '/platform/website', label: 'Website analytics', icon: 'website' as const }] : []),
        ...(can(role, 'projectsControl') ? [{ href: '/platform/projects', label: 'Projects & plot maps', icon: 'projects' as const }] : []),
        ...(can(role, 'plotMapSetup') ? [{ href: '/platform/plot-maps', label: 'Map set-ups', icon: 'maps' as const },
          { href: '/platform/plot-maps/requests', label: 'Map requests', icon: 'maps' as const, badge: newMaps, badgeTone: 'alert' as const }] : []),
        ...(can(role, 'importRequests') ? [{ href: '/platform/imports', label: 'Import requests', icon: 'imports' as const, badge: newImports, badgeTone: 'alert' as const }] : []),
        ...(can(role, 'supportRead') ? [{ href: '/platform/support', label: 'Support', icon: 'support' as const, badge: counts.support, badgeTone: 'alert' as const }] : []),
      ],
    },
    {
      label: 'Administration',
      items: [
        ...(can(role, 'email') ? [{ href: '/platform/email', label: 'E-mail', icon: 'email' as const, badge: counts.emailAttention, badgeTone: 'alert' as const }] : []),
        ...(can(role, 'integrations') ? [{ href: '/platform/integrations', label: 'Integrations', icon: 'integrations' as const }] : []),
        ...(can(role, 'pricingView') ? [{ href: '/platform/pricing', label: 'Pricing', icon: 'pricing' as const }] : []),
        ...(can(role, 'siteContentView') ? [{ href: '/platform/website-content', label: 'Website content', icon: 'content' as const }] : []),
        ...(can(role, 'addons') ? [{ href: '/platform/addons', label: 'Add-ons', icon: 'addons' as const, badge: counts.addonRequests, badgeTone: 'alert' as const }] : []),
        ...(can(role, 'people') ? [{ href: '/platform/people', label: 'People', icon: 'people' as const }] : []),
        ...(can(role, 'staff') ? [{ href: '/platform/staff', label: 'Staff', icon: 'staff' as const }] : []),
        ...(can(role, 'demo') ? [{ href: '/platform/demo', label: 'Demo access', icon: 'demo' as const }] : []),
        ...(can(role, 'staff') ? [{ href: '/platform/assistant', label: 'Rio insights', icon: 'assistant' as const }] : []),
        ...(PLATFORM_AUDIT_READERS.includes(access.role) ? [{ href: '/platform/audit', label: 'Audit log', icon: 'audit' as const }] : []),
      ],
    },
  ].filter((g) => g.items.length > 0)

  const { data: me } = await createServiceClient().from('profiles').select('avatar_url').eq('auth_user_id', access.userId).maybeSingle()
  return <><ConsoleShell groups={groups} userLabel={access.label} roleLabel={roleLabel} avatarUrl={me?.avatar_url ?? null}>{children}</ConsoleShell><Toaster /><FreshAfterSave /></>
}
