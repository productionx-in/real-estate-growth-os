// POST /api/plot-maps/gallery/packs — Virtual Sales Gallery typology packs for one project (owners, admins, managers;
// Inventory on; the project's Interactive Plot Map add-on active). Actions: create / delete a unit type, add / remove a
// floor tab, startPlan → a one-time URL for a plan picture (≤16 MB), finishTurntable / clearTurntable (24-36 pictures → a drag-to-spin turn-around), finishPlan → the server checks and stores WebP
// desktop + mobile derivatives, setRooms (Room Specifications), assign units to a type. Never stores images in the
// database. Strict input, rate-limited, audited.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { gatePlotMapWrite } from '@/lib/plots/gate'
import { createServiceClient } from '@/lib/supabase/server'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'
import { startAerialUpload } from '@/lib/plots/gallery-server'
import { addFloor, assignUnits, clearTurntable, createPack, deletePack, finishPlanUpload, finishTurntable, removeFloor, setRooms } from '@/lib/plots/typology-server'

export const maxDuration = 60

const ids = { orgId: z.string().uuid(), projectId: z.string().uuid() }
const uuid = z.string().uuid()
const Room = z.object({
  name: z.string().max(80),
  dimensions: z.string().max(60).nullish(),
  areaSqft: z.number().finite().nullish(),
  note: z.string().max(300).nullish(),
  pin: z.object({ x: z.number().finite(), y: z.number().finite() }).nullish(),
}).strict()
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), ...ids, name: z.string().max(120) }).strict(),
  z.object({ action: z.literal('delete'), ...ids, visualId: uuid }).strict(),
  z.object({ action: z.literal('addFloor'), ...ids, visualId: uuid, label: z.string().max(60) }).strict(),
  z.object({ action: z.literal('removeFloor'), ...ids, visualId: uuid, floorId: uuid }).strict(),
  z.object({ action: z.literal('startPlan'), ...ids }).strict(),
  z.object({ action: z.literal('finishPlan'), ...ids, visualId: uuid, floorId: uuid, path: z.string().max(200) }).strict(),
  z.object({ action: z.literal('setRooms'), ...ids, visualId: uuid, floorId: uuid, rooms: z.array(Room).max(60) }).strict(),
  z.object({ action: z.literal('finishTurntable'), ...ids, visualId: uuid, items: z.array(z.object({ path: z.string().max(200), name: z.string().max(200) }).strict()).min(1).max(40) }).strict(),
  z.object({ action: z.literal('clearTurntable'), ...ids, visualId: uuid }).strict(),
  z.object({ action: z.literal('assign'), ...ids, visualId: uuid.nullable(), unitIds: z.array(uuid).min(1).max(500) }).strict(),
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
  const limit = await checkDistributedRateLimit({ key: `gallery-packs:${g.context.profile.id}`, limit: 120, windowMs: 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'Too many attempts. Please wait a moment.' }, { status: 429 })
  const base = { orgId: b.orgId, projectId: g.projectId }
  const profileId = g.context.profile.id
  const out = (r: { ok: true } | { ok: false; status: number; error: string }) =>
    r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })

  switch (b.action) {
    case 'create': return out(await createPack(db, { ...base, profileId, name: b.name }))
    case 'delete': return out(await deletePack(db, { ...base, profileId, visualId: b.visualId }))
    case 'addFloor': return out(await addFloor(db, { ...base, profileId, visualId: b.visualId, label: b.label }))
    case 'removeFloor': return out(await removeFloor(db, { ...base, visualId: b.visualId, floorId: b.floorId }))
    case 'startPlan': {
      const t = await startAerialUpload(db, b.orgId)
      return t ? NextResponse.json(t) : NextResponse.json({ error: 'File storage is not available. Please try again.' }, { status: 503 })
    }
    case 'finishPlan': return out(await finishPlanUpload(db, { ...base, profileId, visualId: b.visualId, floorId: b.floorId, path: b.path }))
    case 'setRooms': return out(await setRooms(db, { ...base, visualId: b.visualId, floorId: b.floorId, rooms: b.rooms }))
    case 'finishTurntable': return out(await finishTurntable(db, { ...base, profileId, visualId: b.visualId, items: b.items }))
    case 'clearTurntable': return out(await clearTurntable(db, { ...base, profileId, visualId: b.visualId }))
    case 'assign': return out(await assignUnits(db, { ...base, profileId, visualId: b.visualId, unitIds: b.unitIds }))
  }
}
