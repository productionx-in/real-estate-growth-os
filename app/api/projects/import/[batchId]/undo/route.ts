// POST /api/projects/import/[batchId]/undo — removes an import's units (and the project, if the import created it)
// within 7 days. Refused once any unit is held, booked or sold, or linked to a lead, booking, visit or map shape
// (project_import_undo, migration 20260130). Owners, admins and managers only.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { createServiceClient } from '@/lib/supabase/server'
import { PROJECT_IMPORT_ROLES, commitErrorMessage } from '@/lib/import/project-draft'

const Body = z.object({ orgId: z.string().uuid() })

export async function POST(request: NextRequest, { params }: { params: Promise<{ batchId: string }> }) {
  const { batchId } = await params
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success || !z.string().uuid().safeParse(batchId).success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const auth = await authorizeOrgAccess(parsed.data.orgId, [...PROJECT_IMPORT_ROLES])
  if (!auth.success) return auth.response
  { const gate = await requireModule(parsed.data.orgId, 'projects'); if (gate) return gate }
  const db = createServiceClient()
  const { data, error } = await (db as unknown as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> })
    .rpc('project_import_undo', { p_org: parsed.data.orgId, p_actor: auth.context.profile.id, p_batch: batchId })
  if (error) {
    const m = commitErrorMessage(error.message)
    return NextResponse.json({ error: m.status === 500 ? 'The import could not be undone. Please try again.' : m.message }, { status: m.status === 500 ? 500 : m.status })
  }
  return NextResponse.json(data)
}
