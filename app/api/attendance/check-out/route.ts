// POST /api/attendance/check-out {orgId, workNote?} — end the caller's open site attendance.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { checkOut } from '@/lib/dal/attendance'

const Body = z.object({ orgId: z.string().uuid(), workNote: z.string().trim().max(1000).nullish() }).strict()

export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const access = await authorizeOrgAccess(parsed.data.orgId)
  if (!access.success) return access.response
  const r = await checkOut(access.context.orgId, access.context.profile.id, parsed.data.workNote)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ record: r.record })
}
