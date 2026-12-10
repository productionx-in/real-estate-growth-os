// app/api/public/walk-in/[token]/route.ts — a walk-in's check-in from the site QR code. Public and unauthenticated: the
// workspace and project come only from the link found by its token hash on the server. The body is a strict schema
// (name, mobile, what they are looking for, a honeypot). Rate-limited per network and per link; a filled honeypot is
// accepted silently and dropped; an unknown or turned-off link answers the same "not active" for everyone. Answers only
// with a thank-you naming the on-duty rep's first name — never lead data.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { createServiceClient } from '@/lib/supabase/server'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'
import { checkWalkIn, cleanWalkInToken, thanksMessage } from '@/lib/walk-in/walk-in'
import { recordWalkIn, resolveWalkInToken } from '@/lib/walk-in/server'

const Body = z.object({
  name: z.string().max(100), mobile: z.string().max(20), interest: z.string().max(120).optional(), website: z.string().max(200).optional(),
}).strict()

export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const token = cleanWalkInToken((await params).token)
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown-client'
  const byIp = await checkDistributedRateLimit({ key: `walkin:ip:${ip}`, limit: 20, windowMs: 300_000 })
  if (!byIp.allowed) return NextResponse.json({ error: 'Too many requests from this network. Please try again shortly.' }, { status: 429 })
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Please enter your name and mobile number.' }, { status: 400 })
  if (parsed.data.website) return NextResponse.json({ success: true, message: thanksMessage(null) }) // bot
  const checked = checkWalkIn(parsed.data)
  if (!checked.ok) return NextResponse.json({ error: checked.error, field: checked.field }, { status: 400 })
  const db = createServiceClient()
  const link = token ? await resolveWalkInToken(db, token) : null
  if (!link) return NextResponse.json({ error: 'This check-in link is not active.' }, { status: 404 })
  const perLink = await checkDistributedRateLimit({ key: `walkin:link:${link.linkId}`, limit: 60, windowMs: 60_000 })
  if (!perLink.allowed) return NextResponse.json({ error: 'Please try again in a minute.' }, { status: 429 })
  const out = await recordWalkIn(db, link, checked.value)
  if (!out.ok) return NextResponse.json({ error: 'We could not check you in. Please tell the reception desk.' }, { status: 500 })
  return NextResponse.json({ success: true, message: thanksMessage(out.repFirstName) })
}
