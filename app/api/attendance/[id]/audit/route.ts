// GET /api/attendance/[id]/audit?orgId= — the trail of one record. The person it is about, and reviewers in scope, may read it.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { canReviewAttendance } from '@/lib/attendance'
import { auditTrail, getAttendance, inScope, reviewScopeFor } from '@/lib/dal/attendance'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const orgId = z.string().uuid().safeParse(request.nextUrl.searchParams.get('orgId'))
  if (!orgId.success || !z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const access = await authorizeOrgAccess(orgId.data)
  if (!access.success) return access.response
  const c = access.context
  const record = await getAttendance(c.orgId, id)
  if (!record) return NextResponse.json({ error: 'Record not found.' }, { status: 404 })
  const own = record.profile_id === c.profile.id
  if (!own && !(canReviewAttendance(c.role) && inScope(await reviewScopeFor(c.orgId, c.role, c.profile.id), record.profile_id))) {
    return NextResponse.json({ error: 'Not allowed.' }, { status: 403 })
  }
  return NextResponse.json({ trail: await auditTrail(c.orgId, id) }, { headers: { 'Cache-Control': 'no-store' } })
}
