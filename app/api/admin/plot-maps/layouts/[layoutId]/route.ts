// app/api/admin/plot-maps/layouts/[layoutId]/route.ts — lifecycle of a customer's map (20260138):
// pause / resume (public, partner and quote links go dark and come back), archive (soft delete; may close the
// workspace's removal request) and 1-click restore. The workspace's owners and admins are told in-app and by e-mail.
// Staff with CAN.plotMapSetup, with MFA. Written to the platform log and to the workspace's audit log (in the database).
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authenticatePlatformAdmin, logPlatformAction } from '@/lib/auth/platform'
import { CAN } from '@/lib/platform/portal'
import { createServiceClient } from '@/lib/supabase/server'
import { staffProfileId } from '@/lib/dal/plot-map-staff'
import { LIFECYCLE_ACTIONS, layoutLifecycle } from '@/lib/plots/studio-server'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'

type Ctx = { params: Promise<{ layoutId: string }> }
const Body = z.object({ action: z.enum(LIFECYCLE_ACTIONS), reason: z.string().max(300).nullable().optional(), ticketId: z.string().uuid().nullable().optional() }).strict()

export async function POST(request: NextRequest, { params }: Ctx) {
  const a = await authenticatePlatformAdmin([...CAN.plotMapSetup], true)
  if (!a.success) return a.response
  const { layoutId } = await params
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!z.string().uuid().safeParse(layoutId).success || !parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const limit = await checkDistributedRateLimit({ key: `plotmap:lifecycle:${a.auth.user.id}`, limit: 20, windowMs: 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'Too many attempts. Please wait a moment.' }, { status: 429 })
  const x = await layoutLifecycle(createServiceClient() as never, { layoutId, staffProfileId: await staffProfileId(a.auth.user.id), action: parsed.data.action, reason: parsed.data.reason ?? null, ticketId: parsed.data.ticketId ?? null })
  if (!x.ok) return NextResponse.json({ error: x.error }, { status: x.status })
  await logPlatformAction({
    actorUserId: a.auth.user.id, actorRole: a.auth.platformUser.role, action: `plot_map.layout_${parsed.data.action}`,
    targetEntityType: 'plot_layout', targetEntityId: layoutId, metadata: { org_id: x.orgId, status: x.status, ticket_id: parsed.data.ticketId ?? null },
  })
  return NextResponse.json({ ok: true, status: x.status })
}
