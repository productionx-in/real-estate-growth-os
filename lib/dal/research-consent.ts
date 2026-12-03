// lib/dal/research-consent.ts — the workspace owner's side of research consent (Settings → Organisation).
// Only the workspace owner may switch sharing on or off; the database function audits it in the workspace's own log
// (migration 20260128). Research rows appear only while this is on AND Production X has recorded the signed
// agreement; switching it off removes the workspace from research immediately.
import { createServiceClient } from '@/lib/supabase/server'

export interface ResearchConsent { optIn: boolean; optInAt: string | null; agreementRef: string | null; agreementAt: string | null; active: boolean }

export async function getResearchConsent(orgId: string): Promise<ResearchConsent> {
  const { data } = await createServiceClient().from('organisations')
    .select('research_opt_in, research_opt_in_at, research_agreement_ref, research_agreement_at').eq('id', orgId).maybeSingle()
  const o = (data ?? {}) as { research_opt_in?: boolean; research_opt_in_at?: string | null; research_agreement_ref?: string | null; research_agreement_at?: string | null }
  const optIn = !!o.research_opt_in, agreementRef = o.research_agreement_ref ?? null
  return { optIn, optInAt: o.research_opt_in_at ?? null, agreementRef, agreementAt: o.research_agreement_at ?? null, active: optIn && !!agreementRef }
}

export async function setResearchConsent(orgId: string, member: { role: string; userId: string; profileId: string; label: string }, on: boolean):
  Promise<{ success: true; data: ResearchConsent } | { success: false; error: string; status: number }> {
  if (member.role !== 'owner') return { success: false, error: 'Only the workspace owner can change research data sharing.', status: 403 }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- function added in 20260128; generated types lag
  const { error } = await (createServiceClient() as any).rpc('set_research_owner_consent', {
    p_org: orgId, p_on: on, p_actor: member.userId, p_actor_profile: member.profileId, p_actor_label: member.label,
  })
  if (error) return { success: false, error: 'Could not save your choice. Please try again.', status: 500 }
  return { success: true, data: await getResearchConsent(orgId) }
}
