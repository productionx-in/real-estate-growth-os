// POST /api/admin/plot-map-tickets/[ticketId] — Production X answers a workspace's ticket about a live map
// (20260137): start, resolve (done) or decline (with a reason). The workspace's owners and admins are notified.
// Staff with CAN.plotMapSetup, with MFA. Written to the platform log and to the workspace's audit log.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authenticatePlatformAdmin, logPlatformAction } from '@/lib/auth/platform'
import { CAN } from '@/lib/platform/portal'
import { createServiceClient } from '@/lib/supabase/server'
import { staffTicketAction } from '@/lib/plots/map-tickets'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'

type Ctx = { params: Promise<{ ticketId: string }> }
const Body = z.object({ action: z.enum(['start', 'resolve', 'decline']), reply: z.string().max(1000).nullable().optional() }).strict()

export async function POST(request: NextRequest, { params }: Ctx) {
  const a = await authenticatePlatformAdmin([...CAN.plotMapSetup], true)
  if (!a.success) return a.response
  const { ticketId } = await params
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!z.string().uuid().safeParse(ticketId).success || !parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const limit = await checkDistributedRateLimit({ key: `plotmap:staff-ticket:${a.auth.user.id}`, limit: 30, windowMs: 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'Too many attempts. Please wait a moment.' }, { status: 429 })
  const x = await staffTicketAction(createServiceClient() as never, { id: ticketId, staffUserId: a.auth.user.id, staffLabel: a.auth.profile.full_name || 'Staff', action: parsed.data.action, reply: parsed.data.reply ?? null })
  if (!x.ok) return NextResponse.json({ error: x.error }, { status: x.status })
  await logPlatformAction({
    actorUserId: a.auth.user.id, actorRole: a.auth.platformUser.role, action: `plot_map.ticket_${parsed.data.action}`,
    targetEntityType: 'plot_map_support_ticket', targetEntityId: ticketId, metadata: { org_id: x.orgId },
  })
  return NextResponse.json({ ok: true })
}
