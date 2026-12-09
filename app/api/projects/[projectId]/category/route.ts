// app/api/projects/[projectId]/category/route.ts — change a project's category when its units are of another kind:
// convert every unit, or make the project Mixed use (migration 20260135, one transaction, audited there).
// GET ?category=… says how many units would need converting. Owners, admins and managers.
import { NextResponse, type NextRequest } from 'next/server'
import { authorizeProjectAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { z } from 'zod'
import { changeProjectCategory, unitsOutsideCategory } from '@/lib/dal/project-lifecycle'
import { PROJECT_CATEGORIES } from '@/lib/validations/project'

const Body = z.object({ category: z.enum(PROJECT_CATEGORIES), mode: z.enum(['convert', 'mixed']) })

export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const auth = await authorizeProjectAccess(projectId, ['owner', 'admin', 'manager'])
  if (!auth.success) return auth.response
  { const gate = await requireModule(auth.context.orgId, 'projects'); if (gate) return gate }
  const c = z.enum(PROJECT_CATEGORIES).safeParse(new URL(request.url).searchParams.get('category'))
  if (!c.success) return NextResponse.json({ error: 'Unknown category' }, { status: 400 })
  const counts = await unitsOutsideCategory(auth.context.orgId, projectId, c.data)
  return NextResponse.json({ counts, total: Object.values(counts).reduce((a, b) => a + b, 0) }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  try {
    const { projectId } = await params
    const auth = await authorizeProjectAccess(projectId, ['owner', 'admin', 'manager'])
    if (!auth.success) return auth.response
    { const gate = await requireModule(auth.context.orgId, 'projects'); if (gate) return gate }
    const parsed = Body.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 })
    const r = await changeProjectCategory(auth.context.orgId, projectId, parsed.data.category, parsed.data.mode, auth.context.profile.id)
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ success: true, category: r.category, unitsConverted: r.units_converted })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
