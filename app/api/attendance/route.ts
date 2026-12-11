// GET /api/attendance?orgId=&view=mine|review&status=&projectId=&from=&to= — attendance lists.
// "mine": the caller's own records (and open check-in). "review": the reviewer's scope (owner/admin all; manager their
// team, or all when they lead none). The scope is decided here from the verified membership, never from the request.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { canReviewAttendance } from '@/lib/attendance'
import { listAttendance, myAttendance, openCheckIn, reviewScopeFor } from '@/lib/dal/attendance'

const Query = z.object({
  orgId: z.string().uuid(),
  view: z.enum(['mine', 'review']).default('mine'),
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
  projectId: z.string().uuid().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
})

export async function GET(request: NextRequest) {
  const parsed = Query.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const q = parsed.data
  const access = await authorizeOrgAccess(q.orgId)
  if (!access.success) return access.response
  const { orgId, role, profile } = access.context
  { const gate = await requireModule(orgId, 'projects'); if (gate) return gate }
  const headers = { 'Cache-Control': 'no-store' }
  if (q.view === 'mine') {
    const [records, open] = await Promise.all([myAttendance(orgId, profile.id), openCheckIn(orgId, profile.id)])
    return NextResponse.json({ records, open }, { headers })
  }
  if (!canReviewAttendance(role)) return NextResponse.json({ error: 'Only owners, admins and managers review attendance.' }, { status: 403 })
  const scope = await reviewScopeFor(orgId, role, profile.id)
  const records = await listAttendance(orgId, { scope, status: q.status, projectId: q.projectId, from: q.from, to: q.to })
  return NextResponse.json({ records, scope: scope === 'org' ? 'org' : 'team' }, { headers })
}
