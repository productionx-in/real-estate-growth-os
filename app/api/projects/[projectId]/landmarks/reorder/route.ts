// app/api/projects/[projectId]/landmarks/reorder/route.ts — save a new order for the places (owners and admins).
import { NextResponse, type NextRequest } from 'next/server'
import { authorizeProjectAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { reorderLandmarks } from '@/lib/dal/landmarks'
import { LandmarkReorderSchema } from '@/lib/validations/landmark'

export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  try {
    const { projectId } = await params
    const a = await authorizeProjectAccess(projectId, ['owner', 'admin'])
    if (!a.success) return a.response
    { const gate = await requireModule(a.context.orgId, 'projects'); if (gate) return gate }
    const parsed = LandmarkReorderSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Send the places in the order you want.' }, { status: 400 })
    if (!(await reorderLandmarks(a.context.orgId, projectId, parsed.data.ids))) return NextResponse.json({ error: 'One of those places is not on this project.' }, { status: 400 })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
