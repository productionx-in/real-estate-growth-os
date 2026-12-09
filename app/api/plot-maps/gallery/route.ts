// POST /api/plot-maps/gallery — the Virtual Sales Gallery's settings for one project (owners, admins, managers; Inventory on;
// the project's Interactive Plot Map add-on active). Actions: 'enable' {enabled} switches the gallery tab on or off;
// 'start' → a one-time URL to put an aerial picture (≤16 MB) in the private hand-over folder; 'finish' → the server
// reads it, checks it is a real PNG/JPG/WebP of the live map's shape and stores WebP derivatives (≤4096 / ≤2048 px);
// 'remove' deletes the aerial. Never stores images in the database. Rate-limited, audited.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { gatePlotMapWrite } from '@/lib/plots/gate'
import { createServiceClient } from '@/lib/supabase/server'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'
import { finishAerialUpload, removeAerial, setGalleryEnabled, startAerialUpload } from '@/lib/plots/gallery-server'
import { getLiveLayout, listLayouts } from '@/lib/dal/plot-layouts'

export const maxDuration = 60

const ids = { orgId: z.string().uuid(), projectId: z.string().uuid() }
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('enable'), ...ids, enabled: z.boolean() }).strict(),
  z.object({ action: z.literal('start'), ...ids }).strict(),
  z.object({ action: z.literal('finish'), ...ids, path: z.string().max(200) }).strict(),
  z.object({ action: z.literal('remove'), ...ids }).strict(),
])

export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const b = parsed.data
  const db = createServiceClient()
  const g = await gatePlotMapWrite(b.orgId, async () => {
    const { data } = await db.from('projects').select('id').eq('org_id', b.orgId).eq('id', b.projectId).maybeSingle()
    return data?.id ?? null
  })
  if ('response' in g) return g.response
  const limit = await checkDistributedRateLimit({ key: `gallery:${g.context.profile.id}`, limit: 20, windowMs: 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'Too many attempts. Please wait a moment.' }, { status: 429 })
  const profileId = g.context.profile.id

  if (b.action === 'enable') {
    const r = await setGalleryEnabled(db, { orgId: b.orgId, projectId: g.projectId, profileId, enabled: b.enabled })
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status })
  }
  if (b.action === 'start') {
    const t = await startAerialUpload(db, b.orgId)
    return t ? NextResponse.json(t) : NextResponse.json({ error: 'File storage is not available. Please try again.' }, { status: 503 })
  }
  if (b.action === 'remove') {
    const r = await removeAerial(db, { orgId: b.orgId, projectId: g.projectId, profileId })
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status })
  }
  // finish: the aerial sits under the outlines of the project's first published map, so it must have that page's shape.
  const published = (await listLayouts(b.orgId, g.projectId)).find((l) => l.status === 'published')
  const live = published ? await getLiveLayout(b.orgId, published.id) : null
  const page = live?.image ? { width: live.image.width, height: live.image.height } : null
  const r = await finishAerialUpload(db, { orgId: b.orgId, projectId: g.projectId, profileId, path: b.path, page })
  return r.ok ? NextResponse.json({ ok: true, width: r.width, height: r.height }) : NextResponse.json({ error: r.error }, { status: r.status })
}
