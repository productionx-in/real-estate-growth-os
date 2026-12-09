// POST /api/plot-maps/requests/[requestId] — the workspace's own steps on a map set-up request:
//   file     — a 10-minute link to download the file the workspace sent (open requests only);
//   cancel   — any open request (the file is deleted);
//   changes  — send a preview back to Production X with a note;
//   go_live  — "Approve & Go Live" (owners and admins): the unit links the approver confirmed are applied, then the
//              version is submitted, QA-passed, approved and published in one transaction (plot_map_request_go_live);
//              the step is in the workspace's audit log. Rio never does this on its own.
// Owners, admins and managers; Inventory on. Rate-limited.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { createServiceClient } from '@/lib/supabase/server'
import { MAP_APPROVE_ROLES, MAP_REQUEST_ROLES, getMapRequest, goLive, memberMapRequestAction, memberMapRequestFileUrl } from '@/lib/plots/map-requests'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'

type Ctx = { params: Promise<{ requestId: string }> }
const Body = z.object({
  orgId: z.string().uuid(),
  action: z.enum(['cancel', 'changes', 'go_live', 'file']),
  note: z.string().max(1000).nullable().optional(),
  links: z.array(z.object({ shapeId: z.string().uuid(), unitId: z.string().uuid() }).strict()).max(2000).optional(),
}).strict()

export async function POST(request: NextRequest, { params }: Ctx) {
  const { requestId } = await params
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!z.string().uuid().safeParse(requestId).success || !parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const b = parsed.data
  const auth = await authorizeOrgAccess(b.orgId, [...(b.action === 'go_live' ? MAP_APPROVE_ROLES : MAP_REQUEST_ROLES)])
  if (!auth.success) return auth.response
  { const m = await requireModule(b.orgId, 'inventory'); if (m) return m }
  const limit = await checkDistributedRateLimit({ key: `plotmap:request-action:${auth.context.profile.id}`, limit: 20, windowMs: 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'Too many attempts. Please wait a moment.' }, { status: 429 })
  const db = createServiceClient()
  if (!(await getMapRequest(db, requestId, b.orgId))) return NextResponse.json({ error: 'Request not found.' }, { status: 404 })
  if (b.action === 'file') {
    // The workspace's own sent file, while the request is open: a 10-minute download link.
    const url = await memberMapRequestFileUrl(db, b.orgId, requestId)
    return url ? NextResponse.json({ url }) : NextResponse.json({ error: 'The file is no longer available.' }, { status: 410 })
  }
  if (b.action === 'go_live') {
    const r = await goLive(db, { orgId: b.orgId, profileId: auth.context.profile.id, id: requestId, links: b.links ?? [] })
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ ok: true, versionId: r.versionId, linked: r.linked })
  }
  const r = await memberMapRequestAction(db, { orgId: b.orgId, profileId: auth.context.profile.id, id: requestId, action: b.action, note: b.note ?? null })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true })
}
