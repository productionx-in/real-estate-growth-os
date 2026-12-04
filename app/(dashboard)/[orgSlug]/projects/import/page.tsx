// app/(dashboard)/[orgSlug]/projects/import/page.tsx — Import inventory: a CSV / Excel price list becomes a project +
// inventory draft to review, edit and confirm; a PDF brochure / rate card or a layout picture is sent to Production X
// as a setup request, and the draft they prepare opens here (?request=…) for the same review
// (docs/product/PROJECT_IMPORT.md). Owners, admins and managers only; everyone else gets a 404 here and a 403 from the API.
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { createServiceClient } from '@/lib/supabase/server'
import { PageShell } from '@/components/layout/PageShell'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { getBillingOverview } from '@/lib/dal/billing'
import { getModules } from '@/lib/auth/entitlements'
import { canImportProjects, CATEGORY_TO_KIND } from '@/lib/import/project-draft'
import { ProjectImporter, type RequestDraft, type RequestRow } from '@/components/projects/ProjectImporter'
import { getRequest, listRequests, requestDraft } from '@/lib/import/project-requests'
import type { ProjectCategory } from '@/types/inventory'

export const metadata: Metadata = { title: 'Import inventory' }
export const dynamic = 'force-dynamic'

interface PageProps { params: Promise<{ orgSlug: string }>; searchParams?: Promise<{ project?: string; request?: string }> }

export default async function ProjectImportPage({ params, searchParams }: PageProps) {
  const { orgSlug } = await params
  const sp = (await searchParams) ?? {}
  const wanted = sp.project ?? null
  const { org, role } = await getVerifiedWorkspace(orgSlug)
  if (!canImportProjects(role)) notFound()
  const modules = await getModules(org.id)
  if (!modules.inventory || !modules.projects) notFound()
  const db = createServiceClient()
  const wantedRequest = sp.request && /^[0-9a-f-]{36}$/i.test(sp.request) ? sp.request : null
  const [{ data: projects }, billing, reqRows, opened] = await Promise.all([
    db.from('projects').select('id, name, category').eq('org_id', org.id).order('created_at', { ascending: false }),
    getBillingOverview(org.id),
    listRequests(db, org.id),
    wantedRequest ? getRequest(db, wantedRequest, org.id) : Promise.resolve(null),
  ])
  const requests: RequestRow[] = reqRows.map((r) => ({ id: r.id, projectId: r.project_id, fileName: r.file_name, fileKind: r.file_kind, status: r.status, note: r.note, staffMessage: r.staff_message, createdAt: r.created_at }))
  const openedDraft = opened ? requestDraft(opened) : null
  const reqDraft: RequestDraft | null = opened && openedDraft
    ? { id: opened.id, projectId: opened.project_id, fileName: opened.file_name, fileKind: opened.file_kind, staffMessage: opened.staff_message, draft: openedDraft }
    : null
  const lim = (k: string) => { const l = billing.limits.find((x) => x.kind === k); return { used: l?.used ?? 0, max: l?.max ?? null } }
  const list = (projects ?? []).map((p) => ({ id: p.id, name: p.name, kind: CATEGORY_TO_KIND[p.category as ProjectCategory] ?? 'mixed' }))
  return (
    <PageShell
      title="Import inventory"
      description="Add a project and its units from a CSV or Excel price list — or send a brochure, rate card or layout picture to Production X to set up. You review and confirm before anything is saved."
    >
      <ProjectImporter
        orgSlug={orgSlug}
        orgId={org.id}
        projects={list}
        initialProjectId={list.some((p) => p.id === wanted) ? wanted : null}
        limits={{ projects: lim('projects'), units: lim('inventory') }}
        requests={requests}
        requestDraft={reqDraft}
        key={wantedRequest ?? 'upload'}
      />
    </PageShell>
  )
}
