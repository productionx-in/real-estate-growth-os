// POST /api/plot-maps/tickets — help with a LIVE plot map, without unpublishing it (20260137): report a plot placed
// wrong (priority), ask for a map update, or ask for the map to be removed (Production X archive it, reversibly).
// Owners, admins and managers; Inventory on; the project's add-on active; the map must be this project's and live.
// One open ticket per kind per map. Rate-limited; written to the workspace's audit log.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { gatePlotMapWrite } from '@/lib/plots/gate'
import { createServiceClient } from '@/lib/supabase/server'
import { TICKET_KINDS, raiseMapTicket } from '@/lib/plots/map-tickets'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'

const Body = z.object({
  orgId: z.string().uuid(), projectId: z.string().uuid(), layoutId: z.string().uuid(),
  kind: z.enum(TICKET_KINDS), message: z.string().min(3).max(1000),
}).strict()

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
  const limit = await checkDistributedRateLimit({ key: `plotmap:ticket:${g.context.profile.id}`, limit: 10, windowMs: 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'Too many attempts. Please wait a moment.' }, { status: 429 })
  const r = await raiseMapTicket(db as never, { orgId: b.orgId, projectId: g.projectId, layoutId: b.layoutId, profileId: g.context.profile.id, kind: b.kind, message: b.message })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ id: r.id })
}
