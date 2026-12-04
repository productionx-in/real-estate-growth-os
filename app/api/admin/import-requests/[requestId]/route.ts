// POST /api/admin/import-requests/[requestId] — Production X on a workspace's setup request (Console → Import
// requests): run Rio's reader on the sent file (AI first, the local reader for text PDFs; counts towards the
// workspace's 20 reads a day), send the prepared draft to the workspace, or return the request with a reason.
// Staff with CAN.importRequests, with MFA; audited in the platform log and in the workspace's own audit log.
// Touches only that request: never the workspace's inventory, leads or buyers — the workspace confirms the import.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authenticatePlatformAdmin, logPlatformAction } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { CAN } from '@/lib/platform/portal'
import { runRequestReader, staffRequestAction } from '@/lib/import/project-requests'

export const maxDuration = 120

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('run') }).strict(),
  z.object({ action: z.literal('send'), message: z.string().max(1000).nullable().optional() }).strict(),
  z.object({ action: z.literal('reject'), message: z.string().trim().min(5).max(1000) }).strict(),
])

export async function POST(request: NextRequest, { params }: { params: Promise<{ requestId: string }> }) {
  const a = await authenticatePlatformAdmin([...CAN.importRequests], true)
  if (!a.success) return a.response
  const { requestId } = await params
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success || !z.string().uuid().safeParse(requestId).success) return NextResponse.json({ error: parsed.error?.issues[0]?.message ?? 'Invalid request.' }, { status: 400 })
  const b = parsed.data
  const db = createServiceClient()
  let orgId: string | null = null
  if (b.action === 'run') {
    try {
      const r = await runRequestReader(db, requestId, a.auth.user.id)
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    } catch (e) {
      console.error('[import-requests] reader failed', (e as Error).message.slice(0, 200))
      return NextResponse.json({ error: 'The reader failed. Try again in a minute.' }, { status: 500 })
    }
  } else {
    const r = await staffRequestAction(db, { id: requestId, staffUserId: a.auth.user.id, staffLabel: a.auth.profile.full_name || 'Staff', action: b.action, message: b.message ?? null })
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    orgId = r.orgId
  }
  await logPlatformAction({
    actorUserId: a.auth.user.id, actorRole: a.auth.platformUser.role, action: `project_import_request.${b.action}`,
    targetEntityType: 'project_import_request', targetEntityId: requestId, metadata: orgId ? { org_id: orgId } : {},
  })
  return NextResponse.json({ ok: true })
}
