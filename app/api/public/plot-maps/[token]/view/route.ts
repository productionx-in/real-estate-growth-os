// app/api/public/plot-maps/[token]/view/route.ts — a buyer opened the map link a rep made for them (?v=TOKEN): count
// the open; the first one notes it on the lead and alerts the rep. Sent once per page load. Unknown tokens: no-op.
import { NextResponse, type NextRequest } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { openSharedLayout } from '@/lib/dal/plot-layouts'
import { cleanShareToken, recordMapShareView } from '@/lib/dal/spatial'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'

export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const v = cleanShareToken((await request.json().catch(() => ({})))?.v)
  if (!v) return NextResponse.json({ ok: true })
  const limit = await checkDistributedRateLimit({ key: `plotmap:view:${v}`, limit: 30, windowMs: 3_600_000 })
  if (!limit.allowed) return NextResponse.json({ ok: true })
  const map = await openSharedLayout(token)
  if (map) await recordMapShareView(createServiceClient() as unknown as Parameters<typeof recordMapShareView>[0], v, map.id).catch(() => null)
  return NextResponse.json({ ok: true })
}
