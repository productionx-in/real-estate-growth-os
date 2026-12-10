// app/api/projects/[projectId]/walk-in/route.ts — a project's walk-in QR codes (staff). GET lists the active codes and
// today's walk-ins; POST makes a code (the link is returned once, only its hash is stored); DELETE turns one off.
// Making and turning off are for owners, admins and managers; every step is in the workspace's audit log.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeProjectAccess } from '@/lib/auth/tenant'
import { canManageRouting } from '@/lib/auth/permissions'
import { createServiceClient } from '@/lib/supabase/server'
import { requireModule } from '@/lib/auth/entitlements'
import { auditMember } from '@/lib/dal/org-audit'
import { appUrl } from '@/lib/site/urls'
import { createWalkInLink, listWalkInLinks, revokeWalkInLink, todaysWalkIns } from '@/lib/walk-in/server'

interface RouteParams { params: Promise<{ projectId: string }> }

export async function GET(_req: NextRequest, { params }: RouteParams) {
  const { projectId } = await params
  const a = await authorizeProjectAccess(projectId)
  if (!a.success) return a.response
  { const gate = await requireModule(a.context.orgId, 'projects'); if (gate) return gate }
  const db = createServiceClient()
  const [links, today] = await Promise.all([listWalkInLinks(db, a.context.orgId, projectId), todaysWalkIns(db, a.context.orgId, projectId)])
  return NextResponse.json({ links, today })
}

const Create = z.object({ label: z.string().trim().max(80).optional() }).strict()

export async function POST(request: NextRequest, { params }: RouteParams) {
  const { projectId } = await params
  const a = await authorizeProjectAccess(projectId)
  if (!a.success) return a.response
  { const gate = await requireModule(a.context.orgId, 'projects'); if (gate) return gate }
  if (!canManageRouting(a.context.role)) return NextResponse.json({ error: 'Only an owner, admin or manager can make a walk-in QR code.' }, { status: 403 })
  const body = Create.safeParse(await request.json().catch(() => ({})))
  if (!body.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const made = await createWalkInLink(createServiceClient(), { orgId: a.context.orgId, projectId, profileId: a.context.profile.id, label: body.data.label })
  if (!made.ok) return NextResponse.json({ error: made.error }, { status: 400 })
  await auditMember(request, a.context, a.context.orgId, 'walk_in.link_created', { type: 'project', id: projectId }, { link_id: made.id })
  const base = appUrl() ?? new URL(request.url).origin
  return NextResponse.json({ id: made.id, url: `${base}/walk-in/${made.token}` }, { status: 201 })
}

const Revoke = z.object({ linkId: z.string().uuid() }).strict()

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  const { projectId } = await params
  const a = await authorizeProjectAccess(projectId)
  if (!a.success) return a.response
  { const gate = await requireModule(a.context.orgId, 'projects'); if (gate) return gate }
  if (!canManageRouting(a.context.role)) return NextResponse.json({ error: 'Only an owner, admin or manager can turn off a walk-in QR code.' }, { status: 403 })
  const body = Revoke.safeParse(await request.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const ok = await revokeWalkInLink(createServiceClient(), { orgId: a.context.orgId, linkId: body.data.linkId })
  if (!ok) return NextResponse.json({ error: 'That code was not found.' }, { status: 404 })
  await auditMember(request, a.context, a.context.orgId, 'walk_in.link_revoked', { type: 'project', id: projectId }, { link_id: body.data.linkId })
  return NextResponse.json({ success: true })
}
