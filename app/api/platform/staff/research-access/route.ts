// app/api/platform/staff/research-access/route.ts — the Platform Owner gives or takes away a staff member's
// research permissions (researchDataView / researchDataExport). Audited in platform_audit_logs.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { staffActor } from '@/lib/platform/route-auth'
import { setGrant } from '@/lib/dal/research'

const Body = z.object({ userId: z.string().uuid(), capability: z.enum(['researchDataView', 'researchDataExport']), on: z.boolean() })

export async function POST(request: NextRequest) {
  const a = await staffActor('staff')
  if (!a.success) return a.response
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const r = await setGrant(a.db, a.actor, parsed.data.userId, parsed.data.capability, parsed.data.on)
  if (!r.success) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true, on: r.data.on })
}
