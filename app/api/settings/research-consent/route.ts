// app/api/settings/research-consent/route.ts — the workspace owner switches anonymised research sharing on or off
// (lib/dal/research-consent.ts). Owner only, checked here and again in the data layer; audited by the database.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { setResearchConsent } from '@/lib/dal/research-consent'

const Body = z.object({ orgId: z.string().uuid(), on: z.boolean() })

export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const access = await authorizeOrgAccess(parsed.data.orgId, ['owner'])
  if (!access.success) return access.response
  const c = access.context
  const r = await setResearchConsent(parsed.data.orgId, { role: c.role, userId: c.user.id, profileId: c.profile.id, label: c.profile.full_name }, parsed.data.on)
  if (!r.success) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true, consent: r.data })
}
