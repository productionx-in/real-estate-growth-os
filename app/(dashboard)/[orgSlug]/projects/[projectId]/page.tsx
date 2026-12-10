// app/(dashboard)/[orgSlug]/projects/[projectId]/page.tsx
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Building2, MapPin, Pencil, MapPinned, Upload } from 'lucide-react'
import { createServiceClient } from '@/lib/supabase/server'
import { PageShell } from '@/components/layout/PageShell'
import { ProjectDetailTabs } from '@/components/projects/ProjectDetailTabs'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { WalkInPanel } from '@/components/walk-in/WalkInPanel'
import { DeleteProjectDialog } from '@/components/projects/DeleteProjectDialog'
import { PROJECT_CATEGORY_LABELS, type ProjectCategory } from '@/types/inventory'

export const metadata: Metadata = { title: 'Project Details' }
export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ orgSlug: string; projectId: string }>
}

const STATUS_LABEL: Record<string, string> = {
  planning: 'Planning',
  pre_launch: 'Pre-launch',
  launched: 'Launched',
  ongoing: 'Ongoing',
  completed: 'Completed',
}

const STATUS_COLORS: Record<string, string> = {
  planning: 'bg-surface-hover text-muted border-default',
  pre_launch: 'bg-brand-light text-brand border-brand/30',
  launched: 'bg-success-bg text-success border-success/30',
  ongoing: 'bg-accent-bg text-accent border-accent-border',
  completed: 'bg-surface-hover text-subtle border-default',
}

export default async function ProjectDetailPage({ params }: PageProps) {
  const { orgSlug, projectId } = await params
  const { org, role, isManager, isAdmin } = await getVerifiedWorkspace(orgSlug)
  const service = createServiceClient()

  // Fetch project
  const { data: project } = await service
    .from('projects')
    .select('*')
    .eq('id', projectId)
    .eq('org_id', org.id)
    .maybeSingle()

  if (!project) notFound()

  // Fetch project inventory items
  const { data: inventoryData } = await service
    .from('inventory_items')
    .select(`
      *,
      project:projects(id, name, slug, code, category),
      hierarchy_node:project_hierarchy_nodes(id, name, node_type)
    `)
    .eq('project_id', projectId)
    .order('unit_number', { ascending: true })

  const inventoryItems = inventoryData ?? []

  // Fetch project leads
  const { data: leads } = await service
    .from('leads')
    .select(`
      id, name, phone, email, status, priority, source, created_at,
      project:projects(id, name),
      assignee:profiles!leads_assigned_to_fkey(id, full_name)
    `)
    .eq('org_id', org.id)
    .eq('project_id', projectId)
    .order('created_at', { ascending: false })

  const category = (project.category as ProjectCategory) || 'apartments'

  return (
    <PageShell
      title={
        <div className="flex flex-wrap items-center gap-2.5">
          <span>{project.name}</span>
          {project.code && (
            <span className="font-mono text-xs px-2 py-0.5 rounded bg-brand-light text-brand border border-brand/30">
              {project.code}
            </span>
          )}
        </div>
      }
      description={
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--foreground-muted)]">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${
              STATUS_COLORS[project.status] ?? ''
            }`}
          >
            {STATUS_LABEL[project.status] ?? project.status}
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--surface-muted)] text-[var(--foreground)] border border-[var(--border)] font-medium text-[11px]">
            <Building2 className="w-3 h-3 text-[var(--brand)]" />
            {PROJECT_CATEGORY_LABELS[category] ?? category}
          </span>
          {(project.location || project.city) && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3 h-3 text-subtle" />
              {[project.location, project.city].filter(Boolean).join(', ')}
            </span>
          )}
        </div>
      }
      actions={
        <>
        <Link
          href={`/${orgSlug}/projects/${projectId}/map`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[13px] font-medium bg-[var(--surface)] text-[var(--foreground)] border border-[var(--border)] hover:bg-[var(--surface-muted)] transition-colors shadow-sm"
        >
          <MapPinned className="w-3.5 h-3.5 text-[var(--foreground-muted)]" />
          Plot map
        </Link>
        {isManager ? (
          <Link
            href={`/${orgSlug}/projects/import?project=${projectId}`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[13px] font-medium bg-[var(--surface)] text-[var(--foreground)] border border-[var(--border)] hover:bg-[var(--surface-muted)] transition-colors shadow-sm"
          >
            <Upload className="w-3.5 h-3.5 text-[var(--brand)]" />
            Import inventory
          </Link>
        ) : null}
        {isManager ? (
          <Link
            href={`/${orgSlug}/projects/${projectId}/edit`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[13px] font-medium bg-[var(--surface)] text-[var(--foreground)] border border-[var(--border)] hover:bg-[var(--surface-muted)] transition-colors shadow-sm"
          >
            <Pencil className="w-3.5 h-3.5 text-[var(--foreground-muted)]" />
            Edit Project
          </Link>
        ) : null}
        {isAdmin && <DeleteProjectDialog projectId={projectId} projectName={project.name} orgSlug={orgSlug} />}
        </>
      }
    >
      <div className="mb-4">
        <Link
          href={`/${orgSlug}/projects`}
          className="inline-flex items-center gap-1.5 text-[13px] text-[var(--foreground-muted)] hover:text-[var(--foreground)] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to projects
        </Link>
      </div>

      {isManager ? <div className="mb-4"><WalkInPanel projectId={projectId} projectName={project.name} canManage={isManager} /></div> : null}

      <ProjectDetailTabs
        project={{
          ...project,
          category,
          amenities: Array.isArray(project.amenities) ? (project.amenities as string[]) : [],
          specifications:
            project.specifications &&
            typeof project.specifications === 'object' &&
            !Array.isArray(project.specifications)
              ? (project.specifications as Record<string, unknown>)
              : {},
        }}
        inventoryItems={inventoryItems}
        leads={leads ?? []}
        orgSlug={orgSlug}
        viewerRole={role}
        isManager={isManager}
      />
    </PageShell>
  )
}
