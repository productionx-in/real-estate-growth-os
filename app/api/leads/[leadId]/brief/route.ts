// app/api/leads/[leadId]/brief/route.ts — what a rep needs mid-call without opening the lead: the last three notes or
// outcomes, and the plots/units the buyer asked about. Anyone who can see the lead (authorizeLeadAccess applies the
// role's lead scope and returns 404 otherwise).
import { NextResponse, type NextRequest } from 'next/server'
import { authorizeLeadAccess } from '@/lib/auth/tenant'
import { createServiceClient } from '@/lib/supabase/server'

export async function GET(_request: NextRequest, { params }: { params: Promise<{ leadId: string }> }) {
  const { leadId } = await params
  if (!/^[0-9a-f-]{36}$/i.test(leadId)) return NextResponse.json({ error: 'Invalid lead' }, { status: 400 })
  const auth = await authorizeLeadAccess(leadId)
  if (!auth.success) return auth.response
  const db = createServiceClient() as unknown as { from: (t: string) => any } // eslint-disable-line @typescript-eslint/no-explicit-any
  const orgId = auth.context.lead.org_id
  const [{ data: acts }, { data: links }] = await Promise.all([
    db.from('lead_activities').select('type, note, created_at').eq('lead_id', leadId).not('note', 'is', null).order('created_at', { ascending: false }).limit(3),
    db.from('lead_unit_links').select('unit:inventory_items(unit_number, project:projects(name))').eq('org_id', orgId).eq('lead_id', leadId).limit(5),
  ])
  type Link = { unit: { unit_number: string; project: { name: string } | null } | null }
  return NextResponse.json({
    activities: ((acts ?? []) as { type: string; note: string; created_at: string }[]).map((a) => ({ type: a.type, note: a.note.slice(0, 280), at: a.created_at })),
    units: ((links ?? []) as Link[]).filter((l) => l.unit).map((l) => ({ unitNumber: l.unit!.unit_number, projectName: l.unit!.project?.name ?? '' })),
  }, { headers: { 'Cache-Control': 'private, max-age=30' } })
}
