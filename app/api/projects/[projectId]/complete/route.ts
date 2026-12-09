// app/api/projects/[projectId]/complete/route.ts — mark a project Completed: the way to retire a project that has real
// business (bookings, deals, visits). Keeps everything. Owners, admins and managers; audited; owners and admins hear.
import { NextResponse, type NextRequest } from 'next/server'
import { authorizeProjectAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { auditMember } from '@/lib/dal/org-audit'
import { markProjectCompleted, projectAlert } from '@/lib/dal/project-lifecycle'

export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  try {
    const { projectId } = await params
    const auth = await authorizeProjectAccess(projectId, ['owner', 'admin', 'manager'])
    if (!auth.success) return auth.response
    const { orgId, project } = auth.context
    { const gate = await requireModule(orgId, 'projects'); if (gate) return gate }
    const changed = await markProjectCompleted(orgId, projectId)
    if (changed) {
      await auditMember(request, auth.context, orgId, 'project.completed', { type: 'project', id: projectId }, { name: project.name })
      await projectAlert({ orgId, projectId, projectName: project.name, event: 'completed', who: auth.context.profile.full_name })
    }
    return NextResponse.json({ success: true, alreadyCompleted: !changed })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
