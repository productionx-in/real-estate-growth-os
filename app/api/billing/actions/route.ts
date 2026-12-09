// app/api/billing/actions/route.ts — start a trial, request a plan (or cancel the request), add seats, or renew.
// Owners and admins only. Requesting a plan never changes the active plan or limits (migration 20260133).
// The database computes every amount from the plan catalogue; nothing here accepts a price.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeBillingAccess } from '@/lib/billing/access'
import { runBillingAction } from '@/lib/dal/billing'

const Plan = z.string().regex(/^[a-z_]{2,40}$/)
const Body = z.discriminatedUnion('action', [
  z.object({ orgId: z.string().uuid(), action: z.literal('trial'), plan: Plan }),
  z.object({ orgId: z.string().uuid(), action: z.literal('plan'), plan: Plan, cycle: z.enum(['monthly', 'annual']), discountCode: z.string().trim().max(32).regex(/^[A-Za-z0-9_-]*$/).nullable().optional() }),
  z.object({ orgId: z.string().uuid(), action: z.literal('seats'), seats: z.number().int().min(1).max(500) }),
  z.object({ orgId: z.string().uuid(), action: z.literal('renewal') }),
  z.object({ orgId: z.string().uuid(), action: z.literal('cancel_request') }),
])

export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const { orgId, ...action } = parsed.data
  const access = await authorizeBillingAccess(orgId)
  if (!access.success) return access.response
  const result = await runBillingAction(orgId, access.context.profile.id, action)
  if (!result.success) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json(result.data, { status: action.action === 'cancel_request' ? 200 : 201 })
}
