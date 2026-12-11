// app/api/projects/[projectId]/landmarks/route.ts — Nearby & Connectivity for one project.
//   GET  — anyone in the workspace with access to the project (distances and directions for the team).
//   POST — owners and admins add a place by hand; distance and drive time come from the project's coordinates.
import { NextResponse, type NextRequest } from 'next/server'
import { authorizeProjectAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { canManageLandmarks } from '@/lib/auth/permissions'
import { addLandmark, listLandmarks, projectGeo } from '@/lib/dal/landmarks'
import { mapsKeyConfigured } from '@/lib/nearby/places'
import { fetchCooldownLeft } from '@/lib/nearby'
import { LandmarkCreateSchema } from '@/lib/validations/landmark'
import { auditMember } from '@/lib/dal/org-audit'

interface RouteParams { params: Promise<{ projectId: string }> }

export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const { projectId } = await params
    const a = await authorizeProjectAccess(projectId)
    if (!a.success) return a.response
    const { orgId, role } = a.context
    { const gate = await requireModule(orgId, 'projects'); if (gate) return gate }
    const [geo, landmarks] = await Promise.all([projectGeo(orgId, projectId), listLandmarks(orgId, projectId)])
    return NextResponse.json({
      landmarks, project: { point: geo?.point ?? null }, canManage: canManageLandmarks(role),
      // Auto-fetch needs the platform key; without it the panel says so and everything else keeps working.
      autoFetch: { configured: mapsKeyConfigured(), cooldownMinutes: fetchCooldownLeft(geo?.fetchedAt ?? null), lastFetchedAt: geo?.fetchedAt ?? null },
    })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const { projectId } = await params
    const a = await authorizeProjectAccess(projectId, ['owner', 'admin'])
    if (!a.success) return a.response
    { const gate = await requireModule(a.context.orgId, 'projects'); if (gate) return gate }
    const parsed = LandmarkCreateSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the place details.' }, { status: 400 })
    if (parsed.data.lat === 0 && parsed.data.lng === 0) return NextResponse.json({ error: 'Enter the place’s latitude and longitude.' }, { status: 400 })
    const r = await addLandmark(a.context.orgId, projectId, a.context.profile.id, parsed.data)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 })
    await auditMember(request, a.context, a.context.orgId, 'project.landmark_added', { type: 'project', id: projectId }, { name: r.landmark.name, category: r.landmark.category })
    return NextResponse.json({ landmark: r.landmark }, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
