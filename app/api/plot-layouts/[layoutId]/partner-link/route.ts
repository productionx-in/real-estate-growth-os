// app/api/plot-layouts/[layoutId]/partner-link/route.ts — a channel partner's own link to this map (?cp=CODE). Buyers
// who enquire through it are credited to the partner for the workspace's attribution window (default 45 days). Owners, admins and managers.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { createServiceClient } from '@/lib/supabase/server'
import { partnerShareCode } from '@/lib/dal/spatial'
import { appUrl } from '@/lib/site/urls'

export async function POST(request: NextRequest, { params }: { params: Promise<{ layoutId: string }> }) {
  const { layoutId } = await params
  const parsed = z.object({ orgId: z.string().uuid(), partnerId: z.string().uuid() }).safeParse(await request.json().catch(() => null))
  if (!parsed.success || !z.string().uuid().safeParse(layoutId).success) return NextResponse.json({ error: 'Choose a partner.' }, { status: 400 })
  const access = await authorizeOrgAccess(parsed.data.orgId, ['owner', 'admin', 'manager'])
  if (!access.success) return access.response
  const db = createServiceClient()
  const { data: layout } = await db.from('plot_layouts').select('share_token, share_enabled, status').eq('id', layoutId).eq('org_id', parsed.data.orgId).maybeSingle()
  if (!layout?.share_enabled || !layout.share_token || layout.status !== 'published') return NextResponse.json({ error: 'Turn on the public link for this map first.' }, { status: 409 })
  const code = await partnerShareCode(db as unknown as Parameters<typeof partnerShareCode>[0], parsed.data.orgId, parsed.data.partnerId)
  if (!code) return NextResponse.json({ error: 'Partner not found.' }, { status: 404 })
  return NextResponse.json({ url: `${appUrl(request.nextUrl.origin)}/m/${layout.share_token}?cp=${code}` })
}
