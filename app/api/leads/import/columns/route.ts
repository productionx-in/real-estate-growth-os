// app/api/leads/import/columns/route.ts — the column choices this workspace's smart import remembers
// (lead_import_columns, 20260129). Owners, admins and managers only; every query is scoped to the checked workspace.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { createServiceClient } from '@/lib/supabase/server'
import { FIELD_KEYS, headerKey } from '@/lib/import/smart'
import { IMPORT_ROLES } from '@/lib/import/lead-row'
const OrgId = z.string().uuid()
const SaveBody = z.object({
  orgId: z.string().uuid(),
  choices: z.array(z.object({ header: z.string().min(1).max(200), field: z.enum(FIELD_KEYS) })).min(1).max(100),
})

export async function GET(request: NextRequest) {
  const orgId = OrgId.safeParse(request.nextUrl.searchParams.get('orgId'))
  if (!orgId.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const access = await authorizeOrgAccess(orgId.data, [...IMPORT_ROLES])
  if (!access.success) return access.response
  const { data, error } = await createServiceClient().from('lead_import_columns' as never).select('header_key, field')
    .eq('org_id', orgId.data).order('updated_at', { ascending: false }).limit(2000)
  if (error) return NextResponse.json({ error: 'Could not load saved columns' }, { status: 500 })
  const saved: Record<string, string> = {}
  for (const r of (data ?? []) as { header_key: string; field: string }[]) saved[r.header_key] = r.field
  return NextResponse.json({ saved }, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function POST(request: NextRequest) {
  const parsed = SaveBody.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const access = await authorizeOrgAccess(parsed.data.orgId, [...IMPORT_ROLES])
  if (!access.success) return access.response
  const rows = new Map<string, { org_id: string; header_key: string; field: string; updated_by: string; updated_at: string }>()
  const now = new Date().toISOString()
  for (const c of parsed.data.choices) {
    const key = headerKey(c.header)
    if (key) rows.set(key, { org_id: parsed.data.orgId, header_key: key, field: c.field, updated_by: access.context.profile.id, updated_at: now })
  }
  if (rows.size === 0) return NextResponse.json({ ok: true, saved: 0 })
  const { error } = await createServiceClient().from('lead_import_columns' as never).upsert([...rows.values()] as never, { onConflict: 'org_id,header_key' })
  if (error) return NextResponse.json({ error: 'Could not save column choices' }, { status: 500 })
  return NextResponse.json({ ok: true, saved: rows.size })
}
