// app/(dashboard)/[orgSlug]/projects/import/page.tsx — Import with Rio: a brochure, rate card, layout picture or price
// sheet becomes a project + inventory draft to review, edit and confirm (docs/product/PROJECT_IMPORT.md).
// Owners, admins and managers only; everyone else gets a 404 here and a 403 from the API.
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { createServiceClient } from '@/lib/supabase/server'
import { PageShell } from '@/components/layout/PageShell'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { getBillingOverview } from '@/lib/dal/billing'
import { getModules } from '@/lib/auth/entitlements'
import { canImportProjects, CATEGORY_TO_KIND } from '@/lib/import/project-draft'
import { ProjectImporter } from '@/components/projects/ProjectImporter'
import type { ProjectCategory } from '@/types/inventory'

export const metadata: Metadata = { title: 'Import with Rio' }
export const dynamic = 'force-dynamic'

interface PageProps { params: Promise<{ orgSlug: string }>; searchParams?: Promise<{ project?: string }> }

export default async function ProjectImportPage({ params, searchParams }: PageProps) {
  const { orgSlug } = await params
  const wanted = (await searchParams)?.project ?? null
  const { org, role } = await getVerifiedWorkspace(orgSlug)
  if (!canImportProjects(role)) notFound()
  const modules = await getModules(org.id)
  if (!modules.inventory || !modules.projects) notFound()
  const db = createServiceClient()
  const [{ data: projects }, billing] = await Promise.all([
    db.from('projects').select('id, name, category').eq('org_id', org.id).order('created_at', { ascending: false }),
    getBillingOverview(org.id),
  ])
  const lim = (k: string) => { const l = billing.limits.find((x) => x.kind === k); return { used: l?.used ?? 0, max: l?.max ?? null } }
  const list = (projects ?? []).map((p) => ({ id: p.id, name: p.name, kind: CATEGORY_TO_KIND[p.category as ProjectCategory] ?? 'mixed' }))
  return (
    <PageShell
      title="Import with Rio"
      description="Upload a brochure, rate card, layout picture or price sheet. Rio drafts the project and its units — you review and confirm before anything is saved."
    >
      <ProjectImporter
        orgSlug={orgSlug}
        orgId={org.id}
        projects={list}
        initialProjectId={list.some((p) => p.id === wanted) ? wanted : null}
        limits={{ projects: lim('projects'), units: lim('inventory') }}
      />
    </PageShell>
  )
}
