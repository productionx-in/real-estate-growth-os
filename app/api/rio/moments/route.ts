// app/api/rio/moments/route.ts — which Rio Moment (if any) to show the signed-in person in a workspace. Read-only: nothing
// is recorded until the browser reports the moment was shown (POST /api/rio/moments/[key]). The workspace and the person
// come from the verified session, never from the request body; business data is read only for the caller, and only for roles that may see pipeline numbers (lib/rio/milestones-server.ts).
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { createServiceClient } from '@/lib/supabase/server'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'
import { momentFor } from '@/lib/rio/moments-server'
import { firstNameOf } from '@/lib/rio/moments'

const Query = z.object({ orgId: z.string().uuid() })

export async function GET(request: NextRequest) {
  const q = Query.safeParse({ orgId: request.nextUrl.searchParams.get('orgId') })
  if (!q.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const access = await authorizeOrgAccess(q.data.orgId)
  if (!access.success) return access.response
  const c = access.context
  const limit = await checkDistributedRateLimit({ key: `rio-moments:${c.profile.id}`, limit: 60, windowMs: 10 * 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  const moment = await momentFor(createServiceClient() as never, { orgId: c.orgId, profileId: c.profile.id, fullName: c.profile.full_name, role: c.role })
  return NextResponse.json({ moment, name: c.profile.full_name.trim().slice(0, 60) || firstNameOf(c.profile.full_name) }, { headers: { 'Cache-Control': 'private, no-store' } })
}
