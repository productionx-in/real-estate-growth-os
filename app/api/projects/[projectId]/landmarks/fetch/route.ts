// app/api/projects/[projectId]/landmarks/fetch/route.ts — "Auto-fetch nearby" (owners and admins). The only place a Maps API
// is called. Refuses cleanly, with a plain message, when the project has no coordinates, when no Maps key is configured, or
// when it was fetched a few minutes ago (each press costs money); the manual list keeps working either way.
import { NextResponse, type NextRequest } from 'next/server'
import { authorizeProjectAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { applyFetchedPlaces, projectGeo } from '@/lib/dal/landmarks'
import { mapsKeyConfigured, PlacesError } from '@/lib/nearby/places'
import { fetchCooldownLeft } from '@/lib/nearby'
import { auditMember } from '@/lib/dal/org-audit'

export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  try {
    const { projectId } = await params
    const a = await authorizeProjectAccess(projectId, ['owner', 'admin'])
    if (!a.success) return a.response
    const { orgId } = a.context
    { const gate = await requireModule(orgId, 'projects'); if (gate) return gate }
    if (!mapsKeyConfigured()) return NextResponse.json({ error: 'Auto-fetch is not set up yet. Add places by hand for now.', code: 'maps_not_configured' }, { status: 409 })
    const geo = await projectGeo(orgId, projectId)
    if (!geo?.point) return NextResponse.json({ error: 'Set the project’s location first (Edit project → Location).', code: 'no_coordinates' }, { status: 409 })
    const wait = fetchCooldownLeft(geo.fetchedAt)
    if (wait > 0) return NextResponse.json({ error: `Nearby places were fetched a moment ago. Try again in ${wait} min.`, code: 'cooldown' }, { status: 429 })
    const r = await applyFetchedPlaces(orgId, projectId, a.context.profile.id, geo.point)
    await auditMember(request, a.context, orgId, 'project.landmarks_fetched', { type: 'project', id: projectId }, r)
    return NextResponse.json(r)
  } catch (e) {
    if (e instanceof PlacesError) return NextResponse.json({ error: e.code === 'not_configured' ? 'Auto-fetch is not set up yet. Add places by hand for now.' : 'Google Maps could not be reached. Try again, or add places by hand.', code: e.code }, { status: e.code === 'not_configured' ? 409 : 502 })
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
