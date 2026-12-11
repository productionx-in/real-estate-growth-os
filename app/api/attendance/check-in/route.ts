// POST /api/attendance/check-in {orgId, projectId, lat?, lng?, accuracyM?, workNote?} — start a site attendance.
// The server computes the distance to the project and the geo status; out-of-zone and no-GPS check-ins are allowed
// and flagged for the reviewer. Every check-in starts pending.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { auditMember } from '@/lib/dal/org-audit'
import { canCheckIn } from '@/lib/attendance'
import { checkIn } from '@/lib/dal/attendance'

const Body = z.object({
  orgId: z.string().uuid(), projectId: z.string().uuid(),
  lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(),
  accuracyM: z.number().min(0).max(100000).nullish(), workNote: z.string().trim().max(1000).nullish(),
}).strict()

export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const b = parsed.data
  const access = await authorizeOrgAccess(b.orgId)
  if (!access.success) return access.response
  const c = access.context
  if (!canCheckIn(c.role)) return NextResponse.json({ error: 'Your role cannot check in.' }, { status: 403 })
  { const gate = await requireModule(c.orgId, 'projects'); if (gate) return gate }
  const r = await checkIn(c.orgId, c.profile.id, b)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await auditMember(request, c, c.orgId, 'attendance.checked_in', { type: 'site_attendance', id: r.record.id }, { projectId: b.projectId, geoStatus: r.geoStatus, distanceM: r.distanceM }).catch(() => undefined)
  return NextResponse.json({ record: r.record, geoStatus: r.geoStatus, distanceM: r.distanceM, radiusM: r.radiusM }, { status: 201 })
}
