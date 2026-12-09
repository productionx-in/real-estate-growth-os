// app/(dashboard)/[orgSlug]/projects/[projectId]/map/versions/[versionId]/page.tsx — retired customer "Draw plots" editor.
// Drawing and linking plots is the RE team's work in Console (app/platform/plot-maps/[orgId]/[projectId]/[versionId]);
// the workspace sends the blueprint and approves the preview on the map page. Old links keep the same checks as
// every map route (manager, add-on active, the version belongs to this project), then land on the map page.
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { getModules } from '@/lib/auth/entitlements'
import { getProjectAddon } from '@/lib/plots/addons'
import { createServiceClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Plot map' }
export const dynamic = 'force-dynamic'

export default async function MapVersionEditorPage({ params }: { params: Promise<{ orgSlug: string; projectId: string; versionId: string }> }) {
  const { orgSlug, projectId, versionId } = await params
  if (![projectId, versionId].every((v) => /^[0-9a-f-]{36}$/i.test(v))) notFound()
  const { org, isManager } = await getVerifiedWorkspace(orgSlug)
  const mapHref = `/${orgSlug}/projects/${projectId}/map`
  if (!isManager) redirect(mapHref)
  const [addon, modules] = await Promise.all([getProjectAddon(org.id, projectId, 'plot_maps'), getModules(org.id)])
  if (addon.state !== 'active' || !modules.inventory) redirect(mapHref)
  const { data: v } = await createServiceClient().from('plot_map_versions').select('project_id').eq('org_id', org.id).eq('id', versionId).maybeSingle()
  if (!v || v.project_id !== projectId) notFound()
  redirect(mapHref)
}
