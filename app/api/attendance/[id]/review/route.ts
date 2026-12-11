// POST /api/attendance/[id]/review {orgId, status, reason?} — approve, reject or revert a check-in.
// Owners, admins and managers decide pending records (a manager only inside their team scope, never their own).
// Only owners and admins revert an earlier decision, with a reason. The database re-checks all of it and writes the audit row.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { auditMember } from '@/lib/dal/org-audit'
import { checkDecision } from '@/lib/attendance'
import { decideAttendance, getAttendance, inScope, reviewScopeFor } from '@/lib/dal/attendance'

const Body = z.object({ orgId: z.string().uuid(), status: z.enum(['pending', 'approved', 'rejected']), reason: z.string().trim().max(500).nullish() }).strict()

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const b = parsed.data
  const access = await authorizeOrgAccess(b.orgId, ['owner', 'admin', 'manager'])
  if (!access.success) return access.response
  const c = access.context
  const record = await getAttendance(c.orgId, id)
  if (!record) return NextResponse.json({ error: 'Record not found.' }, { status: 404 })
  const scope = await reviewScopeFor(c.orgId, c.role, c.profile.id)
  if (!inScope(scope, record.profile_id)) return NextResponse.json({ error: 'This person is outside your team.' }, { status: 403 })
  const check = checkDecision({ role: c.role, actorId: c.profile.id, record, to: b.status, reason: b.reason })
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 403 })
  const r = await decideAttendance(c.orgId, c.profile.id, id, b.status, b.reason)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await auditMember(request, c, c.orgId, `attendance.${r.result.event}`, { type: 'site_attendance', id }, { from: r.result.from_status, to: r.result.to_status, sync: r.result.to_sync_status }).catch(() => undefined)
  return NextResponse.json({ record: r.record, event: r.result.event, payrollNeedsUpdate: r.result.to_sync_status === 'reverted_needs_sync' })
}
