// app/api/platform/demo/route.ts — the showcase demo login (Platform Owner / Platform admin, MFA-verified):
// GET status · PUT switch on/off and set the e-mail and password · POST reset the sample data.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { staffActor } from '@/lib/platform/route-auth'
import { configureDemo, demoStatus, resetDemoData } from '@/lib/demo/showcase'

export async function GET() {
  const a = await staffActor('demo')
  if (!a.success) return a.response
  return NextResponse.json(await demoStatus(a.db))
}

export async function PUT(request: NextRequest) {
  const parsed = z.object({
    enabled: z.boolean(),
    email: z.string().trim().email().max(254).optional().nullable(),
    password: z.string().max(128).optional().nullable(),
  }).safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid e-mail address.' }, { status: 400 })
  const a = await staffActor('demo')
  if (!a.success) return a.response
  const r = await configureDemo(a.db, a.actor, parsed.data)
  return r.success ? NextResponse.json(r.data) : NextResponse.json({ error: r.error }, { status: r.status })
}

export async function POST() {
  const a = await staffActor('demo')
  if (!a.success) return a.response
  const r = await resetDemoData(a.db, a.actor)
  return r.success ? NextResponse.json(r.data) : NextResponse.json({ error: r.error }, { status: r.status })
}
