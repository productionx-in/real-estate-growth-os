// app/api/leads/[leadId]/quote/route.ts — a quote for a unit was sent to this buyer: link the unit to the lead, note
// the quote on the lead's history, and (when the unit's project has a shared plot map) add a personal map link whose
// first open alerts the rep. Anyone who can work the lead.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeLeadAccess } from '@/lib/auth/tenant'
import { canWorkLead } from '@/lib/auth/permissions'
import { createServiceClient } from '@/lib/supabase/server'
import { createLeadMapShare, linkLeadUnit } from '@/lib/dal/spatial'
import { appUrl } from '@/lib/site/urls'

const Body = z.object({ unitId: z.string().uuid(), total: z.number().nonnegative().max(1e11), summary: z.string().trim().max(600) })

export async function POST(request: NextRequest, { params }: { params: Promise<{ leadId: string }> }) {
  const { leadId } = await params
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success || !z.string().uuid().safeParse(leadId).success) return NextResponse.json({ error: 'Invalid quote' }, { status: 400 })
  const auth = await authorizeLeadAccess(leadId)
  if (!auth.success) return auth.response
  const { context } = auth
  if (context.role === 'readonly' || !canWorkLead(context.viewer, context.lead)) return NextResponse.json({ error: 'You cannot send quotes to this lead.' }, { status: 403 })
  const db = createServiceClient()
  const { data: unit } = await db.from('inventory_items').select('id, unit_number, project_id').eq('id', parsed.data.unitId).eq('org_id', context.orgId).maybeSingle()
  if (!unit) return NextResponse.json({ error: 'Unit not found' }, { status: 404 })
  const sdb = db as unknown as Parameters<typeof linkLeadUnit>[0]
  await linkLeadUnit(sdb, { orgId: context.orgId, leadId, unitId: unit.id, source: 'rep' })
  await db.from('lead_activities').insert({
    lead_id: leadId, actor_id: context.profile.id, type: 'note_added',
    note: `Quote sent for ${unit.unit_number}: ₹${Math.round(parsed.data.total).toLocaleString('en-IN')} all-in. ${parsed.data.summary}`.slice(0, 1000),
    metadata: { event: 'quote_sent', unit_id: unit.id, total: parsed.data.total },
  })
  // A personal map link when the project has a published, shared plot map.
  const { data: layout } = await db.from('plot_layouts').select('id').eq('org_id', context.orgId).eq('project_id', unit.project_id).eq('status', 'published').eq('share_enabled', true).not('share_token', 'is', null).limit(1).maybeSingle()
  let mapUrl: string | null = null
  if (layout) {
    const r = await createLeadMapShare(sdb, { orgId: context.orgId, leadId, layoutId: layout.id, createdBy: context.profile.id })
    if ('path' in r) mapUrl = `${appUrl(request.nextUrl.origin)}${r.path}`
  }
  return NextResponse.json({ mapUrl, phone: (await db.from('leads').select('phone').eq('id', leadId).maybeSingle()).data?.phone ?? null })
}
