// app/api/platform/research/agreement/route.ts — the Platform Owner records (or clears) a workspace's signed research
// agreement reference. Production X's side of consent; the owner's side is in the workspace's own Settings.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { staffActor } from '@/lib/platform/route-auth'
import { setAgreement } from '@/lib/dal/research'

const Body = z.object({ orgId: z.string().uuid(), ref: z.string().max(120).nullable() })

export async function POST(request: NextRequest) {
  const a = await staffActor('staff')
  if (!a.success) return a.response
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const r = await setAgreement(a.db, a.actor, parsed.data.orgId, parsed.data.ref)
  if (!r.success) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true, ...r.data })
}
