// GET /api/projects/import/units?projectId= — the unit numbers already in a project, so the importer can flag
// duplicates before confirming. Owners, admins and managers of the project's workspace only.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeProjectAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { createServiceClient } from '@/lib/supabase/server'
import { allRows } from '@/lib/supabase/all-rows'
import { PROJECT_IMPORT_ROLES } from '@/lib/import/project-draft'

export async function GET(request: NextRequest) {
  const projectId = request.nextUrl.searchParams.get('projectId') ?? ''
  if (!z.string().uuid().safeParse(projectId).success) return NextResponse.json({ error: 'Invalid project.' }, { status: 400 })
  const auth = await authorizeProjectAccess(projectId, [...PROJECT_IMPORT_ROLES])
  if (!auth.success) return auth.response
  { const gate = await requireModule(auth.context.orgId, 'projects'); if (gate) return gate }
  const db = createServiceClient()
  const rows = await allRows<{ unit_number: string }>((from, to) => db.from('inventory_items').select('unit_number').eq('org_id', auth.context.orgId).eq('project_id', projectId).range(from, to))
  return NextResponse.json({ codes: rows.map((r) => r.unit_number) })
}
