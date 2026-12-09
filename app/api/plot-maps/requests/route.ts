// POST /api/plot-maps/requests — the workspace asks Production X to set up a project's plot map from its layout file
// (DWG, DXF, PDF, SVG, PNG or JPG; up to 25 MB; with the phase / tower / floors it covers). action 'start' → a one-time URL to put the file in the private hand-over
// folder (request bodies are capped at 4.5 MB on the host); action 'submit' → the server takes the file, checks its
// bytes and stores it with a pending request. Nothing is traced or published here. Owners, admins and managers;
// Inventory on; the project's add-on active; one open request per project. Rate-limited, audited.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { gatePlotMapWrite } from '@/lib/plots/gate'
import { createServiceClient } from '@/lib/supabase/server'
import { startMapRequestUpload, submitMapRequest } from '@/lib/plots/map-requests'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'

export const maxDuration = 60

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), orgId: z.string().uuid(), projectId: z.string().uuid() }).strict(),
  z.object({
    action: z.literal('submit'), orgId: z.string().uuid(), projectId: z.string().uuid(),
    path: z.string().max(200), fileName: z.string().min(1).max(255), note: z.string().max(1000).nullable().optional(),
    phaseName: z.string().max(80).nullable().optional(), towerName: z.string().max(80).nullable().optional(), floorInfo: z.string().max(80).nullable().optional(),
  }).strict(),
])

export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const b = parsed.data
  const db = createServiceClient()
  const g = await gatePlotMapWrite(b.orgId, async () => {
    const { data } = await db.from('projects').select('id').eq('org_id', b.orgId).eq('id', b.projectId).maybeSingle()
    return data?.id ?? null
  })
  if ('response' in g) return g.response
  const limit = await checkDistributedRateLimit({ key: `plotmap:request:${g.context.profile.id}`, limit: 10, windowMs: 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'Too many attempts. Please wait a moment.' }, { status: 429 })
  if (b.action === 'start') {
    const t = await startMapRequestUpload(db, b.orgId)
    if (!t) return NextResponse.json({ error: 'File storage is not available. Please try again.' }, { status: 503 })
    return NextResponse.json(t)
  }
  const r = await submitMapRequest(db, { orgId: b.orgId, projectId: g.projectId, profileId: g.context.profile.id, path: b.path, fileName: b.fileName, note: b.note ?? null, scope: { phaseName: b.phaseName, towerName: b.towerName, floorInfo: b.floorInfo } })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ id: r.id })
}
