// app/api/rio/preferences/route.ts — Rio greetings settings. GET: this person's mute and the workspace's switches.
// POST {orgId, muted}: the person's own switch (any member). POST {orgId, moments?, daily?}: the workspace switches
// (owner or admin only, checked here). The role is read from the verified membership, never from the request.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { createServiceClient } from '@/lib/supabase/server'
import { isMuted, readRioSettings, saveRioSettings, setMuted } from '@/lib/rio/moments-server'

const Body = z.object({ orgId: z.string().uuid(), muted: z.boolean().optional(), moments: z.boolean().optional(), daily: z.boolean().optional() }).strict()

export async function GET(request: NextRequest) {
  const orgId = z.string().uuid().safeParse(request.nextUrl.searchParams.get('orgId'))
  if (!orgId.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const access = await authorizeOrgAccess(orgId.data)
  if (!access.success) return access.response
  const db = createServiceClient() as never
  const [settings, muted] = await Promise.all([readRioSettings(db, orgId.data), isMuted(db, orgId.data, access.context.profile.id)])
  return NextResponse.json({ ...settings, muted, canAdmin: ['owner', 'admin'].includes(access.context.role) })
}

export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const b = parsed.data
  const access = await authorizeOrgAccess(b.orgId)
  if (!access.success) return access.response
  const c = access.context
  const db = createServiceClient() as never
  if (b.muted !== undefined && !(await setMuted(db, c.orgId, c.profile.id, b.muted))) return NextResponse.json({ error: 'Could not save' }, { status: 500 })
  if (b.moments !== undefined || b.daily !== undefined) {
    if (!['owner', 'admin'].includes(c.role)) return NextResponse.json({ error: 'Only owners and admins can change this.' }, { status: 403 })
    const saved = await saveRioSettings(db, c.orgId, c.profile.id, { ...(b.moments !== undefined && { moments: b.moments }), ...(b.daily !== undefined && { daily: b.daily }) })
    if (!saved) return NextResponse.json({ error: 'Could not save' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
