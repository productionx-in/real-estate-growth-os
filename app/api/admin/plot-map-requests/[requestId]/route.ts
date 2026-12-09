// POST /api/admin/plot-map-requests/[requestId] — Production X works on a workspace's map set-up request:
//   run     — Rio's background engine (₹0, no AI): trace the file into a new DRAFT version (PDF: optional page);
//   resume  — continue an existing draft after the workspace asked for changes;
//   send    — send the draft to the workspace as a preview (optional message);
//   recall  — take a sent preview back to keep working on it;
//   reject  — return the request with a reason (the file is deleted).
// Staff with CAN.plotMapSetup, with MFA. Staff never link units, approve or publish; the workspace does that.
// Every step is written to the platform log and to the workspace's audit log (actor_kind 'platform').
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authenticatePlatformAdmin, logPlatformAction } from '@/lib/auth/platform'
import { CAN } from '@/lib/platform/portal'
import { createServiceClient } from '@/lib/supabase/server'
import { auditEngineRun, getMapRequest, runMapEngine, staffMapRequestAction } from '@/lib/plots/map-requests'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'

export const maxDuration = 120

type Ctx = { params: Promise<{ requestId: string }> }
const Body = z.object({
  action: z.enum(['run', 'resume', 'send', 'recall', 'reject']),
  page: z.number().int().min(1).max(20).nullable().optional(),
  message: z.string().max(1000).nullable().optional(),
}).strict()

export async function POST(request: NextRequest, { params }: Ctx) {
  const a = await authenticatePlatformAdmin([...CAN.plotMapSetup], true)
  if (!a.success) return a.response
  const { requestId } = await params
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!z.string().uuid().safeParse(requestId).success || !parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const limit = await checkDistributedRateLimit({ key: `plotmap:staff-request:${a.auth.user.id}`, limit: 20, windowMs: 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'Too many attempts. Please wait a moment.' }, { status: 429 })
  const db = createServiceClient()
  const r = await getMapRequest(db, requestId)
  if (!r) return NextResponse.json({ error: 'Request not found.' }, { status: 404 })
  const staffLabel = a.auth.profile.full_name || 'Staff'
  const b = parsed.data
  if (b.action === 'run') {
    const x = await runMapEngine(db, { id: requestId, staffUserId: a.auth.user.id, page: b.page ?? null })
    if (!x.ok) return NextResponse.json({ error: x.error }, { status: x.status })
    await auditEngineRun(db, { id: requestId, orgId: r.org_id, staffLabel, versionId: x.versionId, plots: x.report.plots ?? 0 })
    await logPlatformAction({
      actorUserId: a.auth.user.id, actorRole: a.auth.platformUser.role, action: 'plot_map.request_engine_run',
      targetEntityType: 'plot_map_setup_request', targetEntityId: requestId,
      metadata: { org_id: r.org_id, version_id: x.versionId, mode: x.report.mode, plots: x.report.plots ?? 0, page: x.report.page ?? null },
    })
    return NextResponse.json({ ok: true, versionId: x.versionId, report: x.report })
  }
  const x = await staffMapRequestAction(db, { id: requestId, staffUserId: a.auth.user.id, staffLabel, action: b.action, message: b.message ?? null })
  if (!x.ok) return NextResponse.json({ error: x.error }, { status: x.status })
  await logPlatformAction({
    actorUserId: a.auth.user.id, actorRole: a.auth.platformUser.role, action: `plot_map.request_${b.action}`,
    targetEntityType: 'plot_map_setup_request', targetEntityId: requestId, metadata: { org_id: x.orgId },
  })
  return NextResponse.json({ ok: true })
}
