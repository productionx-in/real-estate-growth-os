// app/api/projects/route.ts
// Secure Project creation: Enforces authentication, multi-org resolution, and RBAC.
import { requireModule } from '@/lib/auth/entitlements'
import { NextResponse, type NextRequest } from 'next/server'
import { ProjectSchema } from '@/lib/validations/project'
import { createProject } from '@/lib/dal/projects'
import { authenticateCaller } from '@/lib/auth/tenant'
import { projectAlert } from '@/lib/dal/project-lifecycle'
import { auditMember } from '@/lib/dal/org-audit'
import { createServiceClient } from '@/lib/supabase/server'

export async function POST(request: NextRequest) {
  try {
    const authResult = await authenticateCaller()
    if (!authResult.success) {
      return authResult.response
    }

    const { auth } = authResult
    const service = createServiceClient()

    const body = await request.json()
    const parsed = ProjectSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    // Resolve target organisation for multi-org users
    const { searchParams } = new URL(request.url)
    let requestedOrgId = (body.orgId || body.org_id || searchParams.get('orgId') || searchParams.get('org_id')) as string | undefined
    const requestedOrgSlug = (body.orgSlug || searchParams.get('orgSlug')) as string | undefined

    if (!requestedOrgId && requestedOrgSlug) {
      const { data: orgBySlug } = await service
        .from('organisations')
        .select('id')
        .eq('slug', requestedOrgSlug)
        .maybeSingle()

      if (orgBySlug) {
        requestedOrgId = orgBySlug.id
      }
    }

    if (!requestedOrgId) {
      const referer = request.headers.get('referer')
      if (referer) {
        try {
          const refPath = new URL(referer).pathname
          const match = refPath.match(/^\/([^/]+)\/projects/)
          if (match && match[1] && match[1] !== 'projects' && match[1] !== 'api') {
            const { data: org } = await service
              .from('organisations')
              .select('id')
              .eq('slug', match[1])
              .maybeSingle()
            if (org) requestedOrgId = org.id
          }
        } catch {
          // ignore
        }
      }
    }

    let targetOrgId: string

    if (requestedOrgId) {
      const { data: membership } = await service
        .from('org_members')
        .select('role')
        .eq('status', 'active')
        .eq('org_id', requestedOrgId)
        .eq('profile_id', auth.profile.id)
        .maybeSingle()

      if (!membership || !['owner', 'admin', 'manager'].includes(membership.role)) {
        return NextResponse.json(
          { error: 'Insufficient permissions for the specified organisation' },
          { status: 403 }
        )
      }
      targetOrgId = requestedOrgId
    } else {
      // Find all memberships for this user
      const { data: memberships } = await service
        .from('org_members')
        .select('org_id, role')
        .eq('status', 'active')
        .eq('profile_id', auth.profile.id)

      if (!memberships || memberships.length === 0) {
        return NextResponse.json({ error: 'No organisation found for user' }, { status: 403 })
      }

      const managerMemberships = memberships.filter((m) =>
        ['owner', 'admin', 'manager'].includes(m.role)
      )

      if (managerMemberships.length === 0) {
        return NextResponse.json(
          { error: 'Managers or above can create projects' },
          { status: 403 }
        )
      }

      if (managerMemberships.length > 1) {
        return NextResponse.json(
          { error: 'User belongs to multiple organisations. Please select a workspace or specify orgId/orgSlug.' },
          { status: 400 }
        )
      }

      targetOrgId = managerMemberships[0].org_id
    }

    { const gate = await requireModule(targetOrgId, 'projects'); if (gate) return gate }
    const { project, error } = await createProject(targetOrgId, parsed.data)
    if (error || !project) {
      return NextResponse.json({ error: error ?? 'Failed to create project' }, { status: 500 })
    }

    await auditMember(request, auth, targetOrgId, 'project.created', { type: 'project', id: project.id }, { name: project.name, category: project.category })
    await projectAlert({ orgId: targetOrgId, projectId: project.id, projectName: project.name, event: 'created', who: auth.profile.full_name })
    return NextResponse.json({ project }, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
