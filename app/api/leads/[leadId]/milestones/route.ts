// app/api/leads/[leadId]/milestones/route.ts — a booked buyer's payment schedule: create it (POST) and demand / record
// payments (PATCH). Sales roles (incl. post-sales) who can work the lead; Sales module on.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeLeadAccess } from '@/lib/auth/tenant'
import { canWorkLead, canWriteSales } from '@/lib/auth/permissions'
import { requireModule } from '@/lib/auth/entitlements'
import { createServiceClient } from '@/lib/supabase/server'
import { createSchedule, leadSchedules, updateMilestone } from '@/lib/dal/milestones'

type Ctx = { params: Promise<{ leadId: string }> }
const STAGES = ['booking', 'agreement', 'plinth', 'slab', 'brickwork', 'finishing', 'handover', 'custom'] as const
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

async function guard(leadId: string) {
  if (!z.string().uuid().safeParse(leadId).success) return { response: NextResponse.json({ error: 'Invalid lead' }, { status: 400 }) }
  const auth = await authorizeLeadAccess(leadId)
  if (!auth.success) return { response: auth.response }
  const { context } = auth
  const gate = await requireModule(context.orgId, 'sales'); if (gate) return { response: gate }
  if (!canWriteSales(context.role) || !canWorkLead(context.viewer, context.lead)) return { response: NextResponse.json({ error: 'You cannot change this buyer’s payments.' }, { status: 403 }) }
  return { context }
}
const db = () => createServiceClient() as unknown as Parameters<typeof leadSchedules>[0]

export async function POST(request: NextRequest, { params }: Ctx) {
  const { leadId } = await params
  const g = await guard(leadId); if ('response' in g) return g.response
  const parsed = z.object({ bookingId: z.string().uuid(), steps: z.array(z.object({ name: z.string().max(60), stage: z.enum(STAGES), pct: z.number().positive().max(100), dueDate: Day.optional().nullable() })).min(1).max(30) }).safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Check the milestones.' }, { status: 400 })
  const r = await createSchedule(db(), { orgId: g.context.orgId, leadId, bookingId: parsed.data.bookingId, steps: parsed.data.steps, actorId: g.context.profile.id })
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 409 })
  return NextResponse.json({ schedules: await leadSchedules(db(), g.context.orgId, leadId) })
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { leadId } = await params
  const g = await guard(leadId); if ('response' in g) return g.response
  const parsed = z.object({ milestoneId: z.string().uuid(), action: z.enum(['demand', 'paid', 'undo']), amount: z.number().nonnegative().max(1e11).optional(), receiptNo: z.string().max(40).optional().nullable(), dueDate: Day.optional().nullable() }).safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const r = await updateMilestone(db(), { orgId: g.context.orgId, leadId, actorId: g.context.profile.id, ...parsed.data })
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 409 })
  return NextResponse.json({ schedules: await leadSchedules(db(), g.context.orgId, leadId) })
}
