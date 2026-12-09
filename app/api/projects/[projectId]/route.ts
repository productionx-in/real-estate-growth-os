// app/api/projects/[projectId]/route.ts
// Secure Project detail routes: Enforces authentication, tenant isolation, and RBAC.
import { describeBlockers, projectDeleteBlockers } from '@/lib/dal/deletion'
import { NextResponse, type NextRequest } from 'next/server'
import { ProjectSchema } from '@/lib/validations/project'
import { getProjectById, updateProject } from '@/lib/dal/projects'
import { authorizeProjectAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { createServiceClient } from '@/lib/supabase/server'
import { auditMember } from '@/lib/dal/org-audit'
import { projectAlert, unitsOutsideCategory } from '@/lib/dal/project-lifecycle'

interface RouteParams {
  params: Promise<{ projectId: string }>
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { projectId } = await params

    // Verify authentication and membership in project's organisation
    const authResult = await authorizeProjectAccess(projectId)
    if (!authResult.success) {
      return authResult.response
    }
    { const gate = await requireModule(authResult.context.orgId, 'projects'); if (gate) return gate }

    const project = await getProjectById(projectId)
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 })
    }

    return NextResponse.json({ project })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest, { params }: RouteParams) {
  try {
    const { projectId } = await params

    // Verify manager/admin/owner permissions on this specific project's organisation
    const authResult = await authorizeProjectAccess(projectId, ['owner', 'admin', 'manager'])
    if (!authResult.success) {
      return authResult.response
    }
    { const gate = await requireModule(authResult.context.orgId, 'projects'); if (gate) return gate }

    const body = await request.json()
    const parsed = ProjectSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const { project, error } = await updateProject(projectId, parsed.data)
    if (error?.startsWith('project category: ')) {
      // The project still has units of another category (migration 20260091): say so plainly.
      // The screen offers to convert every unit or make the project Mixed use (POST ./category).
      const counts = await unitsOutsideCategory(authResult.context.orgId, projectId, parsed.data.category)
      return NextResponse.json({ error: error.slice('project category: '.length), code: 'category_conflict', counts }, { status: 409 })
    }
    if (error || !project) {
      return NextResponse.json({ error: error ?? 'Update failed' }, { status: 500 })
    }

    return NextResponse.json({ project })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const { projectId } = await params

    // Verify admin/owner permissions on this project's organisation
    const authResult = await authorizeProjectAccess(projectId, ['owner', 'admin'])
    if (!authResult.success) {
      return authResult.response
    }
    { const gate = await requireModule(authResult.context.orgId, 'projects'); if (gate) return gate }
    const { orgId, project } = authResult.context

    // The project's exact name must be typed to confirm (a delete cannot be undone).
    const body = (await request.json().catch(() => null)) as { confirmName?: unknown } | null
    if (typeof body?.confirmName !== 'string' || body.confirmName.trim() !== project.name.trim()) {
      return NextResponse.json({ error: 'Type the project name exactly to confirm.' }, { status: 400 })
    }
    // Never take real business with it (lib/dal/deletion.ts).
    const blockers = await projectDeleteBlockers(orgId, projectId)
    if (blockers.length) {
      await auditMember(request, authResult.context, orgId, 'project.delete_blocked', { type: 'project', id: projectId }, { name: project.name, reasons: describeBlockers(blockers) })
      await projectAlert({ orgId, projectId, projectName: project.name, event: 'delete_blocked', who: authResult.context.profile.full_name, detail: describeBlockers(blockers) })
      return NextResponse.json({
        error: `This project can’t be deleted: it has ${describeBlockers(blockers)}. Mark it Completed instead to keep its history.`,
        blockers,
      }, { status: 409 })
    }

    const service = createServiceClient()
    const { count: units } = await service.from('inventory_items').select('id', { count: 'exact', head: true }).eq('org_id', orgId).eq('project_id', projectId)
    const { error } = await service
      .from('projects')
      .delete()
      .eq('id', projectId)
      .eq('org_id', orgId)

    if (error) {
      return NextResponse.json({ error: 'Could not delete the project.' }, { status: 500 })
    }

    await auditMember(request, authResult.context, orgId, 'project.deleted', { type: 'project', id: projectId }, {
      name: project.name, units_removed: units ?? 0,
    })
    await projectAlert({ orgId, projectId, projectName: project.name, event: 'deleted', who: authResult.context.profile.full_name })

    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
