// lib/dal/partner-settings.ts — org_settings.partners (20260122): the channel-partner attribution window, and the
// registration receipts partners received. Server only; callers authorise first.
import { createServiceClient } from '@/lib/supabase/server'
import { partnerSettingsFromStored, type ClaimOutcome, type PartnerSettings } from '@/lib/partners/registration'

// org_settings.partners and partner_registration_receipts are not in the generated types yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => createServiceClient() as unknown as { from: (t: string) => any }

export async function getPartnerSettings(orgId: string): Promise<PartnerSettings> {
  const { data } = await db().from('org_settings').select('partners').eq('org_id', orgId).maybeSingle()
  return partnerSettingsFromStored(data?.partners)
}

export async function savePartnerSettings(orgId: string, actorId: string, s: PartnerSettings): Promise<boolean> {
  const { error } = await db().from('org_settings').upsert({ org_id: orgId, partners: s, updated_by: actorId, updated_at: new Date().toISOString() }, { onConflict: 'org_id' })
  return !error
}

export interface RegistrationReceipt {
  id: string; receiptNumber: string; outcome: ClaimOutcome; buyerName: string; phoneLast4: string
  partner: string; project: string | null; createdAt: string; lockedUntil: string | null; earlierCreditAt: string | null; leadId: string | null
}

/** The latest registration attempts from partners' links in this workspace (newest first). */
export async function recentRegistrationReceipts(orgId: string, limit = 25): Promise<RegistrationReceipt[]> {
  const { data } = await db().from('partner_registration_receipts')
    .select('id, receipt_number, outcome, buyer_name, phone_last4, created_at, locked_until, earlier_credit_at, lead_id, partner:channel_partners(firm_name), project:projects(name)')
    .eq('org_id', orgId).order('created_at', { ascending: false }).limit(limit)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as string, receiptNumber: r.receipt_number as string, outcome: r.outcome as ClaimOutcome, buyerName: r.buyer_name as string,
    phoneLast4: r.phone_last4 as string, partner: (r.partner as { firm_name?: string } | null)?.firm_name ?? 'Partner',
    project: (r.project as { name?: string } | null)?.name ?? null, createdAt: r.created_at as string,
    lockedUntil: (r.locked_until as string | null) ?? null, earlierCreditAt: (r.earlier_credit_at as string | null) ?? null, leadId: (r.lead_id as string | null) ?? null,
  }))
}
