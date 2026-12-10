// POST /api/admin/plot-map-requests/[requestId]/vision — Rio Vision Extract (AI) for a request the free engine cannot
// trace (a scanned PDF page, or a PNG/JPG). multipart/form-data: `image` (a PDF page rendered in the browser, already cropped; omitted
// for PNG/JPG, where the stored file is used), `page`, and `crop` (staff's layout box, JSON fractions; optional) or `quad` (four parcel corners to straighten a photo; then the PDF page is sent whole). The result is a DRAFT; staff review it in the editor and send
// it to the workspace, whose owner or admin approves it. Staff with CAN.plotMapSetup, with MFA. Rate-limited because
// each call costs money. Written to the platform log and the workspace's audit log; the picture itself is not logged.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authenticatePlatformAdmin, logPlatformAction } from '@/lib/auth/platform'
import { CAN } from '@/lib/platform/portal'
import { createServiceClient } from '@/lib/supabase/server'
import { auditEngineRun, getMapRequest } from '@/lib/plots/map-requests'
import { parseCrop, runVisionExtract } from '@/lib/plots/vision-server'
import { parseQuad } from '@/lib/plots/warp'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'

export const maxDuration = 120

type Ctx = { params: Promise<{ requestId: string }> }

export async function POST(request: NextRequest, { params }: Ctx) {
  const a = await authenticatePlatformAdmin([...CAN.plotMapSetup], true)
  if (!a.success) return a.response
  const { requestId } = await params
  if (!z.string().uuid().safeParse(requestId).success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const limit = await checkDistributedRateLimit({ key: `plotmap:vision:${a.auth.user.id}`, limit: 6, windowMs: 10 * 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'Vision Extract is limited to a few runs every ten minutes. Please wait.' }, { status: 429 })
  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const file = form.get('image')
  const pageRaw = form.get('page')
  const page = typeof pageRaw === 'string' && /^\d{1,2}$/.test(pageRaw) ? Number(pageRaw) : null
  if (file !== null && !(file instanceof File)) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  if (file && file.size > 4 * 1024 * 1024) return NextResponse.json({ error: 'The rendered page is too large. Try again.' }, { status: 413 })
  const quad = parseQuad(form.get('quad'))
  const crop = quad ? null : parseCrop(form.get('crop'))
  const phase = form.get('phase') === 'layout' ? 'layout' as const : 'numbers' as const
  const db = createServiceClient()
  const r = await getMapRequest(db, requestId)
  if (!r) return NextResponse.json({ error: 'Request not found.' }, { status: 404 })
  const image = file ? new Uint8Array(await file.arrayBuffer()) : null
  const x = await runVisionExtract(db, { id: requestId, staffUserId: a.auth.user.id, image, page, crop, quad, phase })
  if (!x.ok) return NextResponse.json({ error: x.error }, { status: x.status })
  await auditEngineRun(db, { id: requestId, orgId: r.org_id, staffLabel: a.auth.profile.full_name || 'Staff', versionId: x.versionId, plots: x.report.plots ?? 0 })
  await logPlatformAction({
    actorUserId: a.auth.user.id, actorRole: a.auth.platformUser.role, action: 'plot_map.request_vision_run',
    targetEntityType: 'plot_map_setup_request', targetEntityId: requestId,
    metadata: { phase, org_id: r.org_id, version_id: x.versionId, model: x.report.vision?.model ?? null, plots: x.report.plots ?? 0, cells: x.report.vision?.cells ?? 0, cropped: x.report.vision?.cropped ?? 'none', straightened: !!quad, skew_deg: x.report.layout?.prep?.skewDeg ?? 0, page: page ?? null },
  })
  return NextResponse.json({ ok: true, versionId: x.versionId, report: x.report })
}
