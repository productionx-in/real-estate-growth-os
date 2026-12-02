// app/api/leads/[leadId]/map-share/route.ts — a plot-map link for this one buyer (?v=TOKEN). When they open it the
// rep gets an alert and the lead an activity entry (record_map_share_view). Anyone who can work the lead, not viewers.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeLeadAccess } from '@/lib/auth/tenant'
import { canWorkLead } from '@/lib/auth/permissions'
import { createServiceClient } from '@/lib/supabase/server'
import { createLeadMapShare } from '@/lib/dal/spatial'
import { appUrl } from '@/lib/site/urls'

export async function POST(request: NextRequest, { params }: { params: Promise<{ leadId: string }> }) {
  const { leadId } = await params
  const parsed = z.object({ layoutId: z.string().uuid() }).safeParse(await request.json().catch(() => null))
  if (!parsed.success || !z.string().uuid().safeParse(leadId).success) return NextResponse.json({ error: 'Choose a map.' }, { status: 400 })
  const auth = await authorizeLeadAccess(leadId)
  if (!auth.success) return auth.response
  const { context } = auth
  if (context.role === 'readonly' || !canWorkLead(context.viewer, context.lead)) return NextResponse.json({ error: 'You cannot share with this lead.' }, { status: 403 })
  const r = await createLeadMapShare(createServiceClient() as unknown as Parameters<typeof createLeadMapShare>[0], { orgId: context.orgId, leadId, layoutId: parsed.data.layoutId, createdBy: context.profile.id })
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 409 })
  return NextResponse.json({ url: `${appUrl(request.nextUrl.origin)}${r.path}` })
}
