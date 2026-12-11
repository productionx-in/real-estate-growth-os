// app/api/projects/[projectId]/landmarks/[landmarkId]/route.ts — edit, hide from buyers, or remove one place (owners and admins).
import { NextResponse, type NextRequest } from 'next/server'
import { authorizeProjectAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { deleteLandmark, updateLandmark } from '@/lib/dal/landmarks'
import { LandmarkPatchSchema } from '@/lib/validations/landmark'
import { auditMember } from '@/lib/dal/org-audit'

interface RouteParams { params: Promise<{ projectId: string; landmarkId: string }> }
const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const { projectId, landmarkId } = await params
    if (!isUuid(landmarkId)) return NextResponse.json({ error: 'Place not found.' }, { status: 404 })
    const a = await authorizeProjectAccess(projectId, ['owner', 'admin'])
    if (!a.success) return a.response
    { const gate = await requireModule(a.context.orgId, 'projects'); if (gate) return gate }
    const parsed = LandmarkPatchSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the place details.' }, { status: 400 })
    const r = await updateLandmark(a.context.orgId, projectId, landmarkId, parsed.data)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    await auditMember(request, a.context, a.context.orgId, 'project.landmark_updated', { type: 'project', id: projectId }, { landmark: landmarkId, fields: Object.keys(parsed.data) })
    return NextResponse.json({ landmark: r.landmark })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const { projectId, landmarkId } = await params
    if (!isUuid(landmarkId)) return NextResponse.json({ error: 'Place not found.' }, { status: 404 })
    const a = await authorizeProjectAccess(projectId, ['owner', 'admin'])
    if (!a.success) return a.response
    { const gate = await requireModule(a.context.orgId, 'projects'); if (gate) return gate }
    if (!(await deleteLandmark(a.context.orgId, projectId, landmarkId))) return NextResponse.json({ error: 'Place not found.' }, { status: 404 })
    await auditMember(request, a.context, a.context.orgId, 'project.landmark_removed', { type: 'project', id: projectId }, { landmark: landmarkId })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
