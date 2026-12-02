// app/(dashboard)/[orgSlug]/calculators/page.tsx — sales calculators (cost sheet, loan EMI, affordability, area units)
// for everyone in the workspace, starting from the workspace's defaults (Settings → Calculators).
import type { Metadata } from 'next'
import Link from 'next/link'
import { PageShell } from '@/components/layout/PageShell'
import { Calculators } from '@/components/calculators/Calculators'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { getWorkspaceSettings } from '@/lib/dal/workspace-settings'
import { getModules } from '@/lib/auth/entitlements'
import { createServiceClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Calculators' }

export default async function CalculatorsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { org, isAdmin } = await getVerifiedWorkspace(orgSlug)
  const [settings, modules, { data: projects }] = await Promise.all([
    getWorkspaceSettings(org.id),
    getModules(org.id),
    createServiceClient().from('projects').select('id, name').eq('org_id', org.id).order('name').limit(200),
  ])
  return (
    <PageShell title="Calculators" description="Cost sheet, home-loan EMI, what a buyer can afford, and area units — then send it on WhatsApp.">
      {/* Units load from live inventory when the workspace has it (the inventory APIs check access again). */}
      <Calculators defaults={settings.calculators} areaUnit={settings.inventory.areaUnitBuilt}
        workspace={modules.inventory && (projects ?? []).length ? { orgId: org.id, projects: projects ?? [] } : undefined} />
      {isAdmin && <p className="mt-6 text-[12px] text-muted">Starting values (bank rate, GST, stamp duty, charges) come from <Link className="font-medium text-brand" href={`/${orgSlug}/settings/calculators`}>Settings → Calculators</Link>.</p>}
    </PageShell>
  )
}
