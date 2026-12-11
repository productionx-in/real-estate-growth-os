// GET/PUT /api/attendance/payroll?orgId= — payroll export + webhook settings (org_settings.payroll). Owners and admins only.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { auditMember } from '@/lib/dal/org-audit'
import { getPayrollConfig, savePayrollConfig } from '@/lib/dal/attendance'
import { isTimezone } from '@/lib/attendance/payroll'

const Body = z.object({
  orgId: z.string().uuid(),
  provider: z.enum(['none', 'keka', 'zoho_people']).optional(),
  webhookEnabled: z.boolean().optional(),
  employeeIdField: z.enum(['email', 'phone']).optional(),
  timezone: z.string().max(64).refine(isTimezone, 'Unknown time zone').optional(),
}).strict()

export async function GET(request: NextRequest) {
  const orgId = z.string().uuid().safeParse(request.nextUrl.searchParams.get('orgId'))
  if (!orgId.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const access = await authorizeOrgAccess(orgId.data, ['owner', 'admin'])
  if (!access.success) return access.response
  return NextResponse.json({ config: await getPayrollConfig(access.context.orgId) }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function PUT(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const { orgId, ...patch } = parsed.data
  const access = await authorizeOrgAccess(orgId, ['owner', 'admin'])
  if (!access.success) return access.response
  const saved = await savePayrollConfig(access.context.orgId, patch)
  if (!saved) return NextResponse.json({ error: 'Could not save' }, { status: 500 })
  await auditMember(request, access.context, access.context.orgId, 'attendance.payroll_settings', { type: 'org_settings' }, patch).catch(() => undefined)
  return NextResponse.json({ config: saved })
}
