// app/api/platform/audit/route.ts — CSV export of the platform audit log with the page's filters (Platform Owner and
// Auditor, MFA-verified). Up to 5,000 rows per export.
import { NextResponse, type NextRequest } from 'next/server'
import { authenticatePlatformAdmin, PLATFORM_AUDIT_READERS } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { auditCsv, cleanAuditFilters, readAuditLog } from '@/lib/platform/audit-log'

export async function GET(request: NextRequest) {
  const auth = await authenticatePlatformAdmin(PLATFORM_AUDIT_READERS, true)
  if (!auth.success) return auth.response
  const f = cleanAuditFilters(Object.fromEntries(request.nextUrl.searchParams))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { rows } = await readAuditLog(createServiceClient() as any, { ...f, page: 1 }, { limit: 5000 })
  return new NextResponse(auditCsv(rows), { headers: {
    'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'private, no-store',
    'Content-Disposition': `attachment; filename="re-platform-audit-${new Date().toISOString().slice(0, 10)}.csv"`,
  } })
}
