// app/api/admin/plot-maps/versions/[versionId]/studio/route.ts — Console Studio tools on a draft version (20260138).
// GET  ?orgId=            → Rio QA Check (overlaps, duplicates, unnumbered, out of bounds) + link counts (no unit numbers).
// POST { orgId, action: 'import', format, mode, text } → Blender JSON / named-SVG outlines onto the draft (manual fallback).
// GET  ?orgId=&view=measure → each plot's printed and measured size; inventory agreement as counts only (20260145).
// POST { orgId, action: 'scale', edge: { a, b, length, unit } | null } → the map's scale from one line of known length.
// POST { orgId, action: 'remove_backdrop' }            → drop the 3D backdrop.
// POST { orgId, action: 'generate_backdrop' }          → the clean masterplan drawn from the outlines, as the backdrop.
// POST { orgId, action: 'floor_binding', viewType, towerName, floorFrom, floorTo } → tower typical floor plan bound to a floor range (20260140).
// PUT  multipart { orgId, file }                       → 3D / 2D backdrop (PNG/JPG/WebP ≤ 15 MB), shown 1:1 behind the outlines.
// Staff with CAN.plotMapSetup, with MFA; the database re-checks that staff may draw on this version. Rate-limited, audited.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authenticatePlatformAdmin, logPlatformAction } from '@/lib/auth/platform'
import { CAN } from '@/lib/platform/portal'
import { createServiceClient } from '@/lib/supabase/server'
import { staffProfileId } from '@/lib/dal/plot-map-staff'
import { generateMasterplan, importToDraft, setBackdrop, setFloorBinding, setScale, versionMeasurements, versionQa } from '@/lib/plots/studio-server'
import { BACKDROP_LIMITS, STUDIO_LIMITS } from '@/lib/plots/studio'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'

type Ctx = { params: Promise<{ versionId: string }> }
const uuid = z.string().uuid()
const Pt = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])
const Body = z.discriminatedUnion('action', [
  z.object({ orgId: uuid, action: z.literal('import'), format: z.enum(['blender_json', 'svg']), mode: z.enum(['replace', 'merge']), text: z.string().min(2).max(STUDIO_LIMITS.jsonBytes) }).strict(),
  z.object({ orgId: uuid, action: z.literal('remove_backdrop') }).strict(),
  z.object({ orgId: uuid, action: z.literal('generate_backdrop') }).strict(),
  z.object({ orgId: uuid, action: z.literal('scale'), edge: z.object({ a: Pt, b: Pt, length: z.number().positive().max(100_000), unit: z.enum(['ft', 'm']) }).strict().nullable() }).strict(),
  z.object({ orgId: uuid, action: z.literal('floor_binding'), viewType: z.enum(['masterplan', 'tower_floor_plan']), towerName: z.string().max(60).nullish(), floorFrom: z.number().int().min(-5).max(300).nullish(), floorTo: z.number().int().min(-5).max(300).nullish() }).strict(),
])
const db = () => createServiceClient() as never

async function gate(request: NextRequest, versionId: string, bucket: string) {
  const a = await authenticatePlatformAdmin([...CAN.plotMapSetup], true)
  if (!a.success) return { res: a.response }
  if (!uuid.safeParse(versionId).success) return { res: NextResponse.json({ error: 'Invalid request.' }, { status: 400 }) }
  const limit = await checkDistributedRateLimit({ key: `plotmap:studio:${bucket}:${a.auth.user.id}`, limit: 20, windowMs: 60_000 })
  if (!limit.allowed) return { res: NextResponse.json({ error: 'Too many attempts. Please wait a moment.' }, { status: 429 }) }
  return { a }
}

export async function GET(request: NextRequest, { params }: Ctx) {
  const { versionId } = await params
  const g = await gate(request, versionId, 'qa')
  if (!g.a) return g.res
  const orgId = request.nextUrl.searchParams.get('orgId') ?? ''
  if (!uuid.safeParse(orgId).success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  if (request.nextUrl.searchParams.get('view') === 'measure') {
    const m = await versionMeasurements(db(), orgId, versionId)
    if (!m) return NextResponse.json({ error: 'Version not found.' }, { status: 404 })
    return NextResponse.json({ measure: m }, { headers: { 'Cache-Control': 'no-store' } })
  }
  const qa = await versionQa(db(), orgId, versionId)
  if (!qa) return NextResponse.json({ error: 'Version not found.' }, { status: 404 })
  return NextResponse.json({ qa }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const { versionId } = await params
  const g = await gate(request, versionId, 'post')
  if (!g.a) return g.res
  const a = g.a
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const b = parsed.data
  const actor = await staffProfileId(a.auth.user.id)
  if (b.action === 'import') {
    const r = await importToDraft(db(), { orgId: b.orgId, versionId, staffProfileId: actor, format: b.format, mode: b.mode, text: b.text })
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    await logPlatformAction({ actorUserId: a.auth.user.id, actorRole: a.auth.platformUser.role, action: 'plot_map.studio_import', targetEntityType: 'plot_map_version', targetEntityId: versionId,
      metadata: { org_id: b.orgId, format: b.format, mode: b.mode, imported: r.imported, added: r.added, updated: r.updated, removed: r.removed, skipped: r.skipped.length } })
    return NextResponse.json(r)
  }
  if (b.action === 'generate_backdrop') {
    const r = await generateMasterplan(db(), { orgId: b.orgId, versionId })
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    await logPlatformAction({ actorUserId: a.auth.user.id, actorRole: a.auth.platformUser.role, action: 'plot_map.backdrop_generated', targetEntityType: 'plot_map_version', targetEntityId: versionId,
      metadata: { org_id: b.orgId, plots: r.plots } })
    return NextResponse.json(r)
  }
  if (b.action === 'scale') {
    const r = await setScale(db(), { orgId: b.orgId, versionId, edge: b.edge })
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    await logPlatformAction({ actorUserId: a.auth.user.id, actorRole: a.auth.platformUser.role, action: 'plot_map.scale_set', targetEntityType: 'plot_map_version', targetEntityId: versionId,
      metadata: { org_id: b.orgId, cleared: !b.edge, length: b.edge?.length ?? null, unit: b.edge?.unit ?? null } })
    return NextResponse.json(r)
  }
  if (b.action === 'floor_binding') {
    const r = await setFloorBinding(db(), { orgId: b.orgId, versionId, viewType: b.viewType, towerName: b.towerName, floorFrom: b.floorFrom, floorTo: b.floorTo })
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    await logPlatformAction({ actorUserId: a.auth.user.id, actorRole: a.auth.platformUser.role, action: 'plot_map.floor_binding', targetEntityType: 'plot_map_version', targetEntityId: versionId,
      metadata: { org_id: b.orgId, view_type: b.viewType, tower: b.towerName ?? null, floor_from: b.floorFrom ?? null, floor_to: b.floorTo ?? null } })
    return NextResponse.json(r)
  }
  const r = await setBackdrop(db(), { orgId: b.orgId, versionId, bytes: null })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await logPlatformAction({ actorUserId: a.auth.user.id, actorRole: a.auth.platformUser.role, action: 'plot_map.backdrop_removed', targetEntityType: 'plot_map_version', targetEntityId: versionId, metadata: { org_id: b.orgId } })
  return NextResponse.json(r)
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  const { versionId } = await params
  const g = await gate(request, versionId, 'backdrop')
  if (!g.a) return g.res
  const a = g.a
  if (Number(request.headers.get('content-length') ?? 0) > BACKDROP_LIMITS.bytes + 64_000) return NextResponse.json({ error: 'The backdrop is larger than 15 MB.' }, { status: 413 })
  const form = await request.formData().catch(() => null)
  const orgId = String(form?.get('orgId') ?? ''), file = form?.get('file')
  if (!uuid.safeParse(orgId).success || !(file instanceof Blob)) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  if (file.size > BACKDROP_LIMITS.bytes) return NextResponse.json({ error: 'The backdrop is larger than 15 MB.' }, { status: 413 })
  const r = await setBackdrop(db(), { orgId, versionId, bytes: new Uint8Array(await file.arrayBuffer()) })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await logPlatformAction({ actorUserId: a.auth.user.id, actorRole: a.auth.platformUser.role, action: 'plot_map.backdrop_set', targetEntityType: 'plot_map_version', targetEntityId: versionId, metadata: { org_id: orgId, bytes: file.size } })
  return NextResponse.json(r)
}
