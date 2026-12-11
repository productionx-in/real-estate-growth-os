// GET /api/attendance/export?orgId=&provider=keka|zoho_people&format=csv|xlsx&from=&to=&projectId=&markQueued=1
// Approved, checked-out attendance only (pending and rejected never leave RE). Owners and admins. With markQueued=1 the
// exported records move to "queued for payroll" so the next export does not repeat them.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { auditMember } from '@/lib/dal/org-audit'
import { exportableRows, getPayrollConfig, setSyncStatus } from '@/lib/dal/attendance'
import { ADAPTERS, toCsv, toMatrix } from '@/lib/attendance/payroll'

const Query = z.object({
  orgId: z.string().uuid(),
  provider: z.enum(['keka', 'zoho_people']).optional(),
  format: z.enum(['csv', 'xlsx']).default('csv'),
  from: z.string().datetime().optional(), to: z.string().datetime().optional(),
  projectId: z.string().uuid().optional(),
  markQueued: z.enum(['0', '1']).default('0'),
})

export async function GET(request: NextRequest) {
  const parsed = Query.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const q = parsed.data
  const access = await authorizeOrgAccess(q.orgId, ['owner', 'admin'])
  if (!access.success) return access.response
  const c = access.context
  const cfg = await getPayrollConfig(c.orgId)
  const provider = q.provider ?? (cfg.provider === 'none' ? null : cfg.provider)
  if (!provider) return NextResponse.json({ error: 'Choose Keka or Zoho People in payroll settings first.' }, { status: 409 })
  const adapter = ADAPTERS[provider]
  const { rows, ids } = await exportableRows(c.orgId, q)
  const stamp = new Date().toISOString().slice(0, 10)
  const name = `site-attendance-${provider}-${stamp}`
  if (q.markQueued === '1') {
    // Not all-or-nothing by design: a record that was meanwhile reverted simply stays out of the file's "queued" set.
    await Promise.all(ids.map((id) => setSyncStatus(c.orgId, c.profile.id, id, 'queued')))
  }
  await auditMember(request, c, c.orgId, 'attendance.exported', { type: 'site_attendance' }, { provider, format: q.format, count: rows.length, markQueued: q.markQueued === '1' }).catch(() => undefined)
  if (q.format === 'xlsx') {
    const XLSX = await import('xlsx')
    const ws = XLSX.utils.aoa_to_sheet(toMatrix(adapter, rows, cfg))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance')
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return new NextResponse(new Uint8Array(buf), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${name}.xlsx"`, 'Cache-Control': 'no-store' } })
  }
  return new NextResponse(toCsv(adapter, rows, cfg), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"`, 'Cache-Control': 'no-store' } })
}
