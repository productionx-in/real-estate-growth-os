// POST /api/admin/plot-map-tickets/[ticketId] — Production X answers a workspace's ticket about a live map
// (20260137): start, resolve (done) or decline (with a reason). The workspace's owners and admins are notified.
// 20260138: fix_draft (copy the live map into a draft to correct, the live map stays up) and publish_fix.
// Staff with CAN.plotMapSetup, with MFA. Written to the platform log and to the workspace's audit log.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authenticatePlatformAdmin, logPlatformAction } from '@/lib/auth/platform'
import { CAN } from '@/lib/platform/portal'
import { createServiceClient } from '@/lib/supabase/server'
import { staffTicketAction } from '@/lib/plots/map-tickets'
import { createFixDraft, publishFix } from '@/lib/plots/studio-server'
import { staffProfileId } from '@/lib/dal/plot-map-staff'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'

type Ctx = { params: Promise<{ ticketId: string }> }
const Body = z.object({ action: z.enum(['start', 'resolve', 'decline', 'fix_draft', 'publish_fix']), reply: z.string().max(1000).nullable().optional() }).strict()

export async function POST(request: NextRequest, { params }: Ctx) {
  const a = await authenticatePlatformAdmin([...CAN.plotMapSetup], true)
  if (!a.success) return a.response
  const { ticketId } = await params
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!z.string().uuid().safeParse(ticketId).success || !parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const limit = await checkDistributedRateLimit({ key: `plotmap:staff-ticket:${a.auth.user.id}`, limit: 30, windowMs: 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'Too many attempts. Please wait a moment.' }, { status: 429 })
  const action = parsed.data.action
  if (action === 'fix_draft' || action === 'publish_fix') {
    const actor = await staffProfileId(a.auth.user.id)
    const r = action === 'fix_draft'
      ? await createFixDraft(createServiceClient() as never, { ticketId, staffProfileId: actor })
      : await publishFix(createServiceClient() as never, { ticketId, staffProfileId: actor, reply: parsed.data.reply ?? null })
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    await logPlatformAction({
      actorUserId: a.auth.user.id, actorRole: a.auth.platformUser.role, action: `plot_map.ticket_${action}`,
      targetEntityType: 'plot_map_support_ticket', targetEntityId: ticketId, metadata: { org_id: r.orgId, version_id: r.versionId },
    })
    return NextResponse.json({ ok: true, versionId: r.versionId, ...('projectId' in r ? { editor: `/platform/plot-maps/${r.orgId}/${r.projectId}/${r.versionId}` } : {}) })
  }
  const x = await staffTicketAction(createServiceClient() as never, { id: ticketId, staffUserId: a.auth.user.id, staffLabel: a.auth.profile.full_name || 'Staff', action, reply: parsed.data.reply ?? null })
  if (!x.ok) return NextResponse.json({ error: x.error }, { status: x.status })
  await logPlatformAction({
    actorUserId: a.auth.user.id, actorRole: a.auth.platformUser.role, action: `plot_map.ticket_${parsed.data.action}`,
    targetEntityType: 'plot_map_support_ticket', targetEntityId: ticketId, metadata: { org_id: x.orgId },
  })
  return NextResponse.json({ ok: true })
}
