// POST /api/projects/import/requests/[requestId] — the workspace's own actions on a setup request: cancel it while it
// is open, or send a prepared draft back to Production X with a note. Owners, admins and managers only.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { createServiceClient } from '@/lib/supabase/server'
import { PROJECT_IMPORT_ROLES } from '@/lib/import/project-draft'
import { memberRequestAction } from '@/lib/import/project-requests'

const Body = z.object({ orgId: z.string().uuid(), action: z.enum(['cancel', 'changes']), note: z.string().max(1000).nullable().optional() }).strict()

export async function POST(request: NextRequest, { params }: { params: Promise<{ requestId: string }> }) {
  const { requestId } = await params
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success || !z.string().uuid().safeParse(requestId).success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const b = parsed.data
  const auth = await authorizeOrgAccess(b.orgId, [...PROJECT_IMPORT_ROLES])
  if (!auth.success) return auth.response
  const gate = await requireModule(b.orgId, 'projects') ?? await requireModule(b.orgId, 'inventory')
  if (gate) return gate
  const r = await memberRequestAction(createServiceClient(), { orgId: b.orgId, profileId: auth.context.profile.id, id: requestId, action: b.action, note: b.note ?? null })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true })
}
