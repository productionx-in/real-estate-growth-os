// app/api/public/broker/[code]/route.ts — a channel partner registers a buyer from their no-login link (/b/CODE).
// The buyer (an Indian mobile number) becomes a lead through the normal intake (dedupe, routing, timing) and is
// credited to the partner for the workspace's attribution window (default 45 days) — unless another partner already
// holds an unexpired credit for that buyer: then nothing is overwritten and the partner is told when the earlier
// registration was made (never by whom). Every attempt gets a timestamped receipt (claim_partner_attribution,
// 20260122). Rate-limited; honeypot; the workspace and partner come only from the code, never from the request body.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { createServiceClient } from '@/lib/supabase/server'
import { processInboundLead } from '@/lib/integrations/inbound'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'
import { cleanPartnerCode, noteAttribution, partnerAttributionDays, partnerByCode } from '@/lib/dal/spatial'
import { normalizeIndianMobile, phoneLast4 } from '@/lib/partners/registration'

const Body = z.object({
  name: z.string().trim().min(2).max(80),
  phone: z.string().trim().max(24),
  project: z.string().uuid().optional().nullable(),
  note: z.string().trim().max(500).optional(),
  website: z.string().max(200).optional(), // honeypot
}).strict()

export async function POST(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const code = cleanPartnerCode((await params).code)
  if (!code) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown-client'
  const byIp = await checkDistributedRateLimit({ key: `broker:ip:${ip}`, limit: 20, windowMs: 600_000 })
  const byCode = await checkDistributedRateLimit({ key: `broker:code:${code}`, limit: 60, windowMs: 3_600_000 })
  if (!byIp.allowed || !byCode.allowed) return NextResponse.json({ error: 'Too many registrations. Please try again later.' }, { status: 429 })
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter the buyer’s name and a valid phone number.' }, { status: 400 })
  const b = parsed.data
  if (b.website) return NextResponse.json({ status: 'credited' })
  const phone = normalizeIndianMobile(b.phone)
  if (!phone) return NextResponse.json({ error: 'Enter the buyer’s 10-digit Indian mobile number.' }, { status: 400 })

  const db = createServiceClient()
  const sdb = db as unknown as Parameters<typeof partnerByCode>[0]
  const partner = await partnerByCode(sdb, code)
  if (!partner) return NextResponse.json({ error: 'This link is no longer active.' }, { status: 404 })
  const orgId = partner.orgId // from the code only
  let project: { id: string; name: string } | null = null
  if (b.project) {
    const { data: p } = await db.from('projects').select('id, name').eq('id', b.project).eq('org_id', orgId).maybeSingle()
    project = p ? { id: p.id as string, name: p.name as string } : null
  }
  const result = await processInboundLead(orgId, {
    provider: 'website_webhook', name: b.name, phone, email: null,
    campaignName: `Channel partner: ${partner.firmName}`.slice(0, 200),
    notes: `Registered by channel partner ${partner.firmName}${b.note ? `: ${b.note}` : '.'}`,
    sourceMetadata: { channel: 'partner_link', channel_partner_id: partner.id, partner_code: code },
  }, project ? { projectId: project.id } : {})
  if (!result.success) return NextResponse.json({ error: 'We could not register the buyer. Please try again.' }, { status: 500 })
  const r = result as { leadId?: string; isDuplicate?: boolean; duplicateOfId?: string | null }
  if (!r.leadId) return NextResponse.json({ error: 'We could not register the buyer. Please try again.' }, { status: 500 })
  const leadId = r.leadId

  // One buyer (phone + project), one credit: the database checks every live lead with this number, so a repeat
  // enquiry kept as its own record can't be credited to a second partner.
  const days = await partnerAttributionDays(sdb, orgId)
  const { data, error } = await db.rpc('claim_partner_attribution' as never, {
    p_org: orgId, p_lead: leadId, p_partner: partner.id, p_days: days, p_source: 'registration_link', p_project: project?.id ?? null,
    p_receipt: true, p_buyer_name: b.name, p_phone_last4: phoneLast4(phone),
  } as never)
  const row = (Array.isArray(data) ? data[0] : data) as { outcome: 'credited' | 'already_yours' | 'conflict'; receipt_number: string; credited_at: string | null; locked_until: string | null } | null
  if (error || !row) return NextResponse.json({ error: 'We could not register the buyer. Please try again.' }, { status: 500 })
  if (row.outcome !== 'conflict') {
    await db.from('leads').update({ source: 'referral' }).eq('id', leadId).eq('org_id', orgId)
    if (row.outcome === 'credited' && row.locked_until) await noteAttribution(sdb, leadId, partner.id, row.locked_until, `Registered by channel partner ${partner.firmName} (receipt ${row.receipt_number}) — credited to them for ${days} days`)
  }
  return NextResponse.json({
    status: row.outcome,
    receipt: { number: row.receipt_number, registeredAt: new Date().toISOString(), creditedAt: row.credited_at, lockedUntil: row.locked_until, project: project?.name ?? null, phoneLast4: phoneLast4(phone) },
  })
}
