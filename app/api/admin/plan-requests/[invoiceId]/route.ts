// app/api/admin/plan-requests/[invoiceId]/route.ts — the RE team decides a workspace's plan request:
// "paid" (payment received outside the gateway; reference required), "credit" (activate now, invoice stays due)
// or "reject" (void the invoice, plan unchanged). Platform Owner or finance only, MFA-verified; the database
// re-checks the role and writes both audit logs (migration 20260133).
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authenticatePlatformAdmin } from '@/lib/auth/platform'
import { decidePlanRequest } from '@/lib/dal/plan-requests'

const Body = z.object({
  decision: z.enum(['paid', 'credit', 'reject']),
  reference: z.string().trim().max(100).optional().nullable(),
  note: z.string().trim().max(500).optional().nullable(),
}).refine((b) => b.decision !== 'paid' || (b.reference ?? '').length >= 3, { message: 'Enter the payment reference (bank or UTR number)', path: ['reference'] })

export async function POST(request: NextRequest, { params }: { params: Promise<{ invoiceId: string }> }) {
  const a = await authenticatePlatformAdmin(['super_admin', 'finance_admin'], true)
  if (!a.success) return a.response
  const { invoiceId } = await params
  if (!z.string().uuid().safeParse(invoiceId).success) return NextResponse.json({ error: 'Invalid invoice id' }, { status: 400 })
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the decision' }, { status: 400 })
  const r = await decidePlanRequest({ invoiceId, staffUserId: a.auth.user.id, ...parsed.data })
  if (!r.success) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true, ...r.data })
}
