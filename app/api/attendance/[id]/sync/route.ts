// POST /api/attendance/[id]/sync {orgId, status: queued|synced|not_synced} — payroll sync state. Owners and admins only.
// Only approved records can be queued or synced; "not_synced" acknowledges a reversal (or cancels a queued record).
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { auditMember } from '@/lib/dal/org-audit'
import { getAttendance, setSyncStatus } from '@/lib/dal/attendance'

const Body = z.object({ orgId: z.string().uuid(), status: z.enum(['queued', 'synced', 'not_synced']) }).strict()

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const access = await authorizeOrgAccess(parsed.data.orgId, ['owner', 'admin'])
  if (!access.success) return access.response
  const c = access.context
  const r = await setSyncStatus(c.orgId, c.profile.id, id, parsed.data.status)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await auditMember(request, c, c.orgId, 'attendance.sync_changed', { type: 'site_attendance', id }, { to: parsed.data.status }).catch(() => undefined)
  return NextResponse.json({ record: await getAttendance(c.orgId, id) })
}
