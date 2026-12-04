// app/api/leads/import/suggest/route.ts — Rio suggests RE fields for spreadsheet columns the import rules could not
// place (lib/import/rio-columns.ts). Owners, admins and managers of the workspace only. Receives column titles and a
// few repeated values such as stage names; unsafe values are dropped again on the server before anything is sent.
import { NextResponse, type NextRequest } from 'next/server'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { SuggestBody, suggestColumns } from '@/lib/import/rio-columns'
import { IMPORT_ROLES } from '@/lib/import/lead-row'

export const maxDuration = 60

export async function POST(request: NextRequest) {
  const parsed = SuggestBody.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const access = await authorizeOrgAccess(parsed.data.orgId, [...IMPORT_ROLES])
  if (!access.success) return access.response
  const result = await suggestColumns(parsed.data)
  return NextResponse.json(result, { headers: { 'Cache-Control': 'private, no-store' } })
}
