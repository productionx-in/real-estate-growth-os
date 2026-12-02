// app/api/platform/staff/[id]/invite/route.ts — resend a staff member's setup e-mail with a fresh one-time link
// (Platform Owner only; only for someone who has not signed in yet).
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { staffActor } from '@/lib/platform/route-auth'
import { resendStaffInvite } from '@/lib/platform/portal'
import { appUrl } from '@/lib/site/urls'

type Ctx = { params: Promise<{ id: string }> }

export async function POST(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const a = await staffActor('staff')
  if (!a.success) return a.response
  const r = await resendStaffInvite(a.db, a.actor, id, appUrl(request.nextUrl.origin))
  return r.success ? NextResponse.json(r.data) : NextResponse.json({ error: r.error }, { status: r.status })
}
