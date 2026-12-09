// POST /api/plot-maps/gallery/tour — the 360° tour for one project (owners, admins, managers; Inventory on; the project's
// Interactive Plot Map add-on active). Actions: 'start' → a one-time URL to put a panorama (≤16 MB) in the private hand-over
// folder; 'add' {path,name} → the server checks it is a real 2:1 PNG/JPG/WebP and stores WebP derivatives (≤4096 / ≤2048 px);
// 'remove' {sceneId}; 'publish' {published} switches the public /p/<slug>/tour page. Never stores images in the database.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { gatePlotMapWrite } from '@/lib/plots/gate'
import { createServiceClient } from '@/lib/supabase/server'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'
import { startAerialUpload } from '@/lib/plots/gallery-server'
import { addScene, removeScene, setTourPublic } from '@/lib/plots/tour-server'

export const maxDuration = 60

const ids = { orgId: z.string().uuid(), projectId: z.string().uuid() }
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), ...ids }).strict(),
  z.object({ action: z.literal('add'), ...ids, path: z.string().max(200), name: z.string().max(120) }).strict(),
  z.object({ action: z.literal('remove'), ...ids, sceneId: z.string().uuid() }).strict(),
  z.object({ action: z.literal('publish'), ...ids, published: z.boolean() }).strict(),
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
  const limit = await checkDistributedRateLimit({ key: `gallery-tour:${g.context.profile.id}`, limit: 20, windowMs: 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'Too many attempts. Please wait a moment.' }, { status: 429 })
  const profileId = g.context.profile.id

  if (b.action === 'start') {
    const t = await startAerialUpload(db, b.orgId)
    return t ? NextResponse.json(t) : NextResponse.json({ error: 'File storage is not available. Please try again.' }, { status: 503 })
  }
  const r = b.action === 'add' ? await addScene(db, { orgId: b.orgId, projectId: g.projectId, profileId, path: b.path, name: b.name })
    : b.action === 'remove' ? await removeScene(db, { orgId: b.orgId, projectId: g.projectId, profileId, sceneId: b.sceneId })
    : await setTourPublic(db, { orgId: b.orgId, projectId: g.projectId, profileId, published: b.published })
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status })
}
