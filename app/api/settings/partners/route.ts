// app/api/settings/partners/route.ts — Settings → Sales structure → Channel-partner credit: how long a buyer
// registered by a partner stays credited to them (7–180 days, default 45). Owners and admins; audited.
// Existing credits keep the end date they were given; the new window applies to new registrations.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { auditMember } from '@/lib/dal/org-audit'
import { getPartnerSettings, savePartnerSettings } from '@/lib/dal/partner-settings'
import { MAX_ATTRIBUTION_DAYS, MIN_ATTRIBUTION_DAYS } from '@/lib/partners/registration'

const Schema = z.object({ orgId: z.string().uuid(), attributionDays: z.number().int().min(MIN_ATTRIBUTION_DAYS).max(MAX_ATTRIBUTION_DAYS) }).strict()

export async function PUT(request: NextRequest) {
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: `Choose between ${MIN_ATTRIBUTION_DAYS} and ${MAX_ATTRIBUTION_DAYS} days.` }, { status: 400 })
  const { orgId, attributionDays } = parsed.data
  const access = await authorizeOrgAccess(orgId, ['owner', 'admin'])
  if (!access.success) return access.response
  const before = await getPartnerSettings(orgId)
  if (!(await savePartnerSettings(orgId, access.context.profile.id, { attributionDays }))) {
    return NextResponse.json({ error: 'Could not save the settings.' }, { status: 500 })
  }
  await auditMember(request, access.context, orgId, 'settings.partners_saved', { type: 'organisation', id: orgId }, { before, after: { attributionDays } })
  return NextResponse.json({ ok: true })
}
