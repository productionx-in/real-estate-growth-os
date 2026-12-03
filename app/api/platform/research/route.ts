// app/api/platform/research/route.ts — Console → Research & client data, as JSON or CSV.
// GET ?tab=leads|clients&<filters>[&format=csv]. MFA-verified staff; then the research grant (lib/dal/research.ts:
// the Platform Owner always, anyone else only with researchDataView / researchDataExport). CSV exports are audited.
import { NextResponse, type NextRequest } from 'next/server'
import { staffActor } from '@/lib/platform/route-auth'
import { exportClients, exportResearchLeads, listClients, listResearchLeads } from '@/lib/dal/research'
import { paramsObject } from '@/lib/research/schema'

export async function GET(request: NextRequest) {
  const a = await staffActor('dashboard')
  if (!a.success) return a.response
  const params = paramsObject(request.nextUrl.searchParams)
  const tab = params.tab === 'clients' ? 'clients' : 'leads'
  if (params.format === 'csv') {
    const r = tab === 'clients' ? await exportClients(a.db, a.actor, params) : await exportResearchLeads(a.db, a.actor, params)
    if (!r.success) return NextResponse.json({ error: r.error }, { status: r.status })
    return new NextResponse(r.data.csv, { headers: {
      'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename="re-research-${tab}-${new Date().toISOString().slice(0, 10)}.csv"`,
    } })
  }
  const r = tab === 'clients' ? await listClients(a.db, a.actor, params) : await listResearchLeads(a.db, a.actor, params)
  if (!r.success) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json(r.data, { headers: { 'Cache-Control': 'private, no-store' } })
}
