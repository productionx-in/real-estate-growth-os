// app/api/projects/[projectId]/delete-check/route.ts — before the delete dialog asks for the name: what (if anything)
// stops this project from being deleted, so the screen can offer "Mark as Completed" instead. Owners and admins.
import { NextResponse, type NextRequest } from 'next/server'
import { authorizeProjectAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { describeBlockers, projectDeleteBlockers } from '@/lib/dal/deletion'

export async function GET(_request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  try {
    const { projectId } = await params
    const auth = await authorizeProjectAccess(projectId, ['owner', 'admin'])
    if (!auth.success) return auth.response
    { const gate = await requireModule(auth.context.orgId, 'projects'); if (gate) return gate }
    const blockers = await projectDeleteBlockers(auth.context.orgId, projectId)
    return NextResponse.json({ canDelete: blockers.length === 0, blockers, summary: blockers.length ? describeBlockers(blockers) : null },
      { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
