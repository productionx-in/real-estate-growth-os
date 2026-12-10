// app/api/rio/moments/[key]/route.ts — the browser reports what happened to a moment: shown, dismissed or acted on.
// `shown` is the idempotency point (the first caller gets fresh:true; a second tab or a retry does not). The period a
// moment belongs to is decided here. Only the caller's own row can be touched.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { createServiceClient } from '@/lib/supabase/server'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'
import { isMomentKey } from '@/lib/rio/moments'
import { recordOutcome, recordShown } from '@/lib/rio/moments-server'

const Body = z.object({ orgId: z.string().uuid(), action: z.enum(['shown', 'dismissed', 'acted']) }).strict()

export async function POST(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success || !isMomentKey(key)) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const access = await authorizeOrgAccess(parsed.data.orgId)
  if (!access.success) return access.response
  const c = access.context
  const limit = await checkDistributedRateLimit({ key: `rio-moments:${c.profile.id}`, limit: 60, windowMs: 10 * 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  const db = createServiceClient() as never
  if (parsed.data.action === 'shown') {
    const r = await recordShown(db, { orgId: c.orgId, profileId: c.profile.id, fullName: c.profile.full_name, role: c.role, key })
    return NextResponse.json(r, { status: r.ok ? 200 : 500 })
  }
  const ok = await recordOutcome(db, { orgId: c.orgId, profileId: c.profile.id, key, action: parsed.data.action })
  return NextResponse.json({ ok }, { status: ok ? 200 : 500 })
}
