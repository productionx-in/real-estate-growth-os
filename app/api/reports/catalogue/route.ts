// app/api/reports/catalogue/route.ts — a catalogue report, or the whole MIS pack, as CSV for a date range
// (lib/reports/range.ts). Owners, admins, managers and read-only members (roles that see every lead), Analytics
// module on. Cells that could start a formula in a spreadsheet are escaped. MIS packs are noted in the audit log.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { getCatalogue, memberNames } from '@/lib/dal/report-catalogue'
import { auditMember } from '@/lib/dal/org-audit'
import { catalogueCsv, misCsv } from '@/lib/reports/csv'
import { createServiceClient } from '@/lib/supabase/server'
import { RANGE_KEYS, formatIstTime, rangeSlug, resolveRange } from '@/lib/reports/range'

const Q = z.object({
  orgId: z.string().uuid(),
  report: z.enum(['funnel', 'sources', 'team', 'leads', 'mis']),
  range: z.enum(RANGE_KEYS).optional(),
  from: z.string().max(10).optional(),
  to: z.string().max(10).optional(),
})

export async function GET(request: NextRequest) {
  const q = Q.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!q.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const { orgId, report } = q.data
  const access = await authorizeOrgAccess(orgId, ['owner', 'admin', 'manager', 'readonly'])
  if (!access.success) return access.response
  const m = await requireModule(orgId, 'analytics'); if (m) return m
  const range = resolveRange(q.data)
  const needNames = report === 'team' || report === 'mis'
  const [c, names] = await Promise.all([getCatalogue(orgId, range), needNames ? memberNames(orgId) : Promise.resolve(new Map<string, string>())])
  let body: string
  if (report === 'mis') {
    const { data: org } = await createServiceClient().from('organisations').select('name').eq('id', orgId).maybeSingle()
    body = misCsv(c, names, { org: org?.name ?? 'Workspace', range: range.label, generatedAt: formatIstTime(new Date()) })
    await auditMember(request, access.context, orgId, 'report.mis_exported', { type: 'report', id: 'mis' }, { range: range.label })
  } else {
    body = catalogueCsv(report, c, names)
  }
  return new NextResponse(body, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="re-${report}-${rangeSlug(range)}.csv"`, 'Cache-Control': 'no-store' },
  })
}
