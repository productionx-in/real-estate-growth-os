// lib/sales/auth.ts
// Standardized authentication and tenant authorization helper for Sales API endpoints.

import { NextResponse } from 'next/server'
import { authenticateCaller, authorizeLeadAccess, authorizeOrgAccess, type TenantContext } from '@/lib/auth/tenant'
import { canWorkLead } from '@/lib/auth/permissions'
import { createServiceClient } from '@/lib/supabase/server'
import type { MemberRole } from '@/types/database'

export async function authorizeSalesRequest(
  orgId: string | null | undefined,
  allowedRoles?: readonly MemberRole[]
): Promise<
  | { success: true; context: TenantContext }
  | { success: false; response: NextResponse }
> {
  if (!orgId) {
    return {
      success: false,
      response: NextResponse.json({ error: 'Missing required orgId' }, { status: 400 }),
    }
  }

  const authRes = await authenticateCaller()
  if (!authRes.success) return authRes

  const orgAccess = await authorizeOrgAccess(orgId, allowedRoles ? [...allowedRoles] : undefined)
  if (!orgAccess.success) return orgAccess

  return { success: true, context: orgAccess.context }
}

/**
 * A sales record (booking, blocking, deal, site visit) created for a lead: the caller must be able to work that lead
 * (lib/auth/permissions.ts canWorkLead — e.g. a sales exec only their own leads), and the lead must belong to the
 * organisation the record is created in. Without this, the org-level role check alone let a sales exec book a unit
 * for any buyer in the workspace, including leads they cannot see.
 */
export async function authorizeSalesLead(orgId: string, leadId: unknown): Promise<NextResponse | null> {
  if (typeof leadId !== 'string' || !/^[0-9a-f-]{36}$/i.test(leadId)) {
    return NextResponse.json({ error: 'Choose a valid lead.' }, { status: 400 })
  }
  const lead = await authorizeLeadAccess(leadId)
  if (!lead.success) return lead.response
  if (lead.context.lead.org_id !== orgId) return NextResponse.json({ error: 'Lead not found' }, { status: 404 })
  if (!canWorkLead(lead.context.viewer, lead.context.lead)) {
    return NextResponse.json({ error: 'You can only do this for leads you work on.' }, { status: 403 })
  }
  return null
}

/** An existing deal or site visit being changed: the same rule as above, on the record's own lead. */
export async function authorizeSalesRecordLead(orgId: string, table: 'deals' | 'site_visits', id: unknown): Promise<NextResponse | null> {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const { data } = await createServiceClient().from(table).select('lead_id').eq('id', id).eq('org_id', orgId).maybeSingle()
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return authorizeSalesLead(orgId, (data as { lead_id: string }).lead_id)
}
