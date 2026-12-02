// app/api/sales/channel-partners/[id]/link/route.ts — a channel partner's no-login registration link (/b/CODE): they
// register buyers from their phone and get credit for the workspace's attribution window (default 45 days). Owners, admins and managers.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { createServiceClient } from '@/lib/supabase/server'
import { partnerShareCode } from '@/lib/dal/spatial'
import { appUrl } from '@/lib/site/urls'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const parsed = z.object({ orgId: z.string().uuid() }).safeParse(await request.json().catch(() => null))
  if (!parsed.success || !z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const access = await authorizeOrgAccess(parsed.data.orgId, ['owner', 'admin', 'manager'])
  if (!access.success) return access.response
  { const gate = await requireModule(parsed.data.orgId, 'sales'); if (gate) return gate }
  const code = await partnerShareCode(createServiceClient() as unknown as Parameters<typeof partnerShareCode>[0], parsed.data.orgId, id)
  if (!code) return NextResponse.json({ error: 'Partner not found.' }, { status: 404 })
  return NextResponse.json({ url: `${appUrl(request.nextUrl.origin)}/b/${code}` })
}
