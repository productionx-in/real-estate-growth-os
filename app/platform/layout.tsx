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
import { settingsLinks } from '@/lib/platform/settings-hub'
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
  // Ten entries, so the rail never scrolls on a desktop screen. Related pages live behind one entry as tabs (Plot Maps)
  // or on a hub page (Settings); `also` keeps the entry highlighted on those pages.
  const settingsBadge = (counts.emailAttention ?? 0) + (counts.addonRequests ?? 0)
  const groups: ConsoleNavGroup[] = [
    { label: 'Overview', items: [{ href: '/platform', label: 'Dashboard', icon: 'dashboard' as const }] },
    {
      label: 'Customers',
      items: [
        ...(can(role, 'organisations') ? [{ href: '/platform/organisations', label: 'Organisations', icon: 'organisations' as const, also: ['/platform/provision'] }] : []),
        ...(research.view ? [{ href: '/platform/research', label: 'Research', icon: 'research' as const }] : []),
        ...(['super_admin', 'finance_admin', 'auditor'].includes(role) ? [{ href: '/platform/payments', label: 'Payments', icon: 'payments' as const }] : []),
      ],
    },
    {
      label: 'Work',
      items: [
        ...(can(role, 'salesRead') ? [counts.newRequests
          ? { href: '/platform/sales?stage=new', label: 'Sales', icon: 'sales' as const, badge: counts.newRequests, badgeTone: 'alert' as const, also: ['/platform/sales'] }
          : { href: '/platform/sales', label: 'Sales', icon: 'sales' as const, badge: counts.followUps, badgeTone: 'info' as const }] : []),
        ...(can(role, 'plotMapSetup')
          ? [{ href: '/platform/plot-maps', label: 'Plot Maps', icon: 'maps' as const, badge: newMaps, badgeTone: 'alert' as const, also: ['/platform/plot-maps', '/platform/projects'] }]
          : can(role, 'projectsControl') ? [{ href: '/platform/projects', label: 'Plot Maps', icon: 'maps' as const }] : []),
        ...(can(role, 'importRequests') ? [{ href: '/platform/imports', label: 'Imports', icon: 'imports' as const, badge: newImports, badgeTone: 'alert' as const }] : []),
        ...(can(role, 'supportRead') ? [{ href: '/platform/support', label: 'Support', icon: 'support' as const, badge: counts.support, badgeTone: 'alert' as const }] : []),
      ],
    },
    {
      label: 'Site & settings',
      items: [
        ...(can(role, 'website') ? [{ href: '/platform/website', label: 'Website', icon: 'website' as const, also: ['/platform/website-content'] }]
          : can(role, 'siteContentView') ? [{ href: '/platform/website-content', label: 'Website', icon: 'website' as const }] : []),
        ...(settingsLinks(role, PLATFORM_AUDIT_READERS.includes(access.role)).length ? [{ href: '/platform/settings', label: 'Settings', icon: 'settings' as const, badge: settingsBadge, badgeTone: 'alert' as const,
          also: ['/platform/email', '/platform/integrations', '/platform/pricing', '/platform/addons', '/platform/people', '/platform/staff', '/platform/demo', '/platform/assistant', '/platform/audit'] }] : []),
      ],
    },
  ].filter((g) => g.items.length > 0)

  const { data: me } = await createServiceClient().from('profiles').select('avatar_url').eq('auth_user_id', access.userId).maybeSingle()
  return <><ConsoleShell groups={groups} userLabel={access.label} roleLabel={roleLabel} avatarUrl={me?.avatar_url ?? null}>{children}</ConsoleShell><Toaster /><FreshAfterSave /></>
}
