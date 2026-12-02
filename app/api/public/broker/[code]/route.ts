// app/api/public/broker/[code]/route.ts — a channel partner registers a buyer from their no-login link (/b/CODE).
// The buyer becomes a lead through the normal intake (dedupe, routing, timing) and is credited to the partner for 45
// days — unless another partner already holds an unexpired credit for that buyer. Rate-limited; honeypot; the
// workspace and partner come only from the code, never from the request body.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { createServiceClient } from '@/lib/supabase/server'
import { processInboundLead } from '@/lib/integrations/inbound'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'
import { attributeToPartner, cleanPartnerCode, lockedToOtherPartner, partnerByCode } from '@/lib/dal/spatial'

const Body = z.object({
  name: z.string().trim().min(2).max(80),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{8,20}$/),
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
  if (b.website) return NextResponse.json({ status: 'registered' })

  const db = createServiceClient()
  const sdb = db as unknown as Parameters<typeof partnerByCode>[0]
  const partner = await partnerByCode(sdb, code)
  if (!partner) return NextResponse.json({ error: 'This link is no longer active.' }, { status: 404 })
  const orgId = partner.orgId // from the code only
  let projectId: string | null = null
  if (b.project) {
    const { data: p } = await db.from('projects').select('id').eq('id', b.project).eq('org_id', orgId).maybeSingle()
    projectId = p?.id ?? null
  }
  const result = await processInboundLead(orgId, {
    provider: 'website_webhook', name: b.name, phone: b.phone, email: null,
    campaignName: `Channel partner: ${partner.firmName}`.slice(0, 200),
    notes: `Registered by channel partner ${partner.firmName}${b.note ? `: ${b.note}` : '.'}`,
    sourceMetadata: { channel: 'partner_link', channel_partner_id: partner.id, partner_code: code },
  }, projectId ? { projectId } : {})
  if (!result.success) return NextResponse.json({ error: 'We could not register the buyer. Please try again.' }, { status: 500 })
  const r = result as { leadId?: string; isDuplicate?: boolean; duplicateOfId?: string | null }
  if (!r.leadId) return NextResponse.json({ status: 'registered' })
  // Already credited to another partner (the same buyer registered before): say so, credit nobody new.
  if (r.duplicateOfId && await lockedToOtherPartner(sdb, r.duplicateOfId, partner.id)) return NextResponse.json({ status: 'already_registered' })
  await db.from('leads').update({ source: 'referral' }).eq('id', r.leadId).eq('org_id', orgId)
  const credited = await attributeToPartner(sdb, { orgId, leadId: r.leadId, code })
  return NextResponse.json({ status: credited ? 'registered' : 'already_registered' })
}
