// lib/dal/spatial.ts — the selling loop around the shared plot map (migration 20260115). Server only; callers
// authorise first. Tables are service-role only.
//   • linkLeadUnit       the plot/unit a lead asked about, shown on the lead
//   • attributeToPartner a broker's tagged link (?cp=CODE) credits the buyer for the workspace's window (default 45 days; first broker keeps it)
//   • partnerShareCode   the broker's code, made on first use
//   • createLeadMapShare a link for one buyer (?v=TOKEN); the first open alerts the rep (record_map_share_view)
import { randomBytes } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { partnerSettingsFromStored } from '@/lib/partners/registration'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, 'public', any>
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export const cleanPartnerCode = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim().toUpperCase() : ''
  return /^[A-Z0-9]{6,12}$/.test(s) ? s : null
}
export const cleanShareToken = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim() : ''
  return /^[A-Za-z0-9_-]{32,64}$/.test(s) ? s : null
}

export async function linkLeadUnit(db: Db, i: { orgId: string; leadId: string; unitId: string; source: 'map_enquiry' | 'map_visit_request' | 'rep' }) {
  // The unit must belong to the same organisation as the lead.
  const { data: u } = await db.from('inventory_items').select('id').eq('id', i.unitId).eq('org_id', i.orgId).maybeSingle()
  if (!u) return false
  const { error } = await db.from('lead_unit_links').upsert({ lead_id: i.leadId, unit_id: i.unitId, org_id: i.orgId, source: i.source }, { onConflict: 'lead_id,unit_id', ignoreDuplicates: true })
  return !error
}

/** Credit the lead to the broker whose code tagged the link, for the workspace's attribution window. Atomic
 *  (claim_partner_attribution, 20260122): an unexpired credit held by another broker is kept. */
export async function attributeToPartner(db: Db, i: { orgId: string; leadId: string; code: string; projectId?: string | null }) {
  const { data: cp } = await db.from('channel_partners').select('id, status').eq('org_id', i.orgId).eq('share_code', i.code).maybeSingle()
  if (!cp || cp.status !== 'active') return null
  const days = await partnerAttributionDays(db, i.orgId)
  const { data, error } = await db.rpc('claim_partner_attribution', { p_org: i.orgId, p_lead: i.leadId, p_partner: cp.id, p_days: days, p_source: 'map_link', p_project: i.projectId ?? null })
  const row = Array.isArray(data) ? data[0] : data
  if (error || !row || row.outcome === 'conflict') return null
  if (row.outcome === 'credited') await noteAttribution(db, i.leadId, cp.id as string, row.locked_until as string, `Came through a channel partner’s map link — credited to them for ${days} days`)
  return cp.id as string
}

/** The workspace's attribution window in days (Settings → Sales structure; default 45). */
export async function partnerAttributionDays(db: Db, orgId: string): Promise<number> {
  const { data } = await db.from('org_settings').select('partners').eq('org_id', orgId).maybeSingle()
  return partnerSettingsFromStored(data?.partners).attributionDays
}

/** Noted on the lead under the person it is assigned to (activities need an actor; skipped while unassigned). */
export async function noteAttribution(db: Db, leadId: string, partnerId: string, lockedUntil: string, note: string) {
  const { data: lead } = await db.from('leads').select('assigned_to').eq('id', leadId).maybeSingle()
  if (lead?.assigned_to) await db.from('lead_activities').insert({ lead_id: leadId, actor_id: lead.assigned_to, type: 'note_added', note, metadata: { event: 'partner_attributed', channel_partner_id: partnerId, locked_until: lockedUntil } })
}

export async function partnerShareCode(db: Db, orgId: string, partnerId: string): Promise<string | null> {
  const { data: cp } = await db.from('channel_partners').select('id, share_code').eq('id', partnerId).eq('org_id', orgId).maybeSingle()
  if (!cp) return null
  if (cp.share_code) return cp.share_code as string
  for (let attempt = 0; attempt < 5; attempt++) {
    const bytes = randomBytes(8)
    const code = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')
    const { error } = await db.from('channel_partners').update({ share_code: code }).eq('id', partnerId).eq('org_id', orgId).is('share_code', null)
    if (!error) {
      const { data: again } = await db.from('channel_partners').select('share_code').eq('id', partnerId).maybeSingle()
      if (again?.share_code) return again.share_code as string
    }
  }
  return null
}

/** A map link for one buyer. The layout must be published and shared. Returns the path to send. */
export async function createLeadMapShare(db: Db, i: { orgId: string; leadId: string; layoutId: string; createdBy: string }): Promise<{ path: string } | { error: string }> {
  const { data: layout } = await db.from('plot_layouts').select('id, share_token, share_enabled, status').eq('id', i.layoutId).eq('org_id', i.orgId).maybeSingle()
  if (!layout || layout.status !== 'published' || !layout.share_enabled || !layout.share_token) return { error: 'Turn on the public link for this map first (Projects → Plot map).' }
  const { data: lead } = await db.from('leads').select('id').eq('id', i.leadId).eq('org_id', i.orgId).maybeSingle()
  if (!lead) return { error: 'Lead not found.' }
  const token = randomBytes(32).toString('base64url')
  const { error } = await db.from('lead_map_shares').insert({ org_id: i.orgId, lead_id: i.leadId, layout_id: layout.id, share_token: token, created_by: i.createdBy })
  if (error) return { error: 'The link could not be created.' }
  return { path: `/m/${layout.share_token}?v=${token}` }
}

/** A buyer opened their link: counted; the first open alerts the rep. Only for the map the link was made for. */
export async function recordMapShareView(db: Db, token: string, layoutId: string) {
  const { data: share } = await db.from('lead_map_shares').select('layout_id').eq('share_token', token).maybeSingle()
  if (!share || share.layout_id !== layoutId) return null
  const { data } = await db.rpc('record_map_share_view', { p_token: token })
  return (Array.isArray(data) ? data[0] : data) as { org_id: string; lead_id: string; layout_id: string } | null
}

/** Taxes and standard charges for the full-cost estimate on a shared map — only when the developer shows prices. */
export async function mapCostSettings(map: { orgId: string; showPrices: boolean }) {
  if (!map.showPrices) return null
  const { getWorkspaceSettings } = await import('@/lib/dal/workspace-settings')
  const c = (await getWorkspaceSettings(map.orgId)).calculators
  return { gstPct: c.gstPct, stampDutyPct: c.stampDutyPct, registrationPct: c.registrationPct, charges: c.charges }
}

/** The project's site coordinates for a shared map, when set. */
export async function mapSiteLocation(map: { projectId: string }) {
  const { createServiceClient } = await import('@/lib/supabase/server')
  const { data } = await createServiceClient().from('projects').select('latitude, longitude').eq('id', map.projectId).maybeSingle()
  const lat = Number(data?.latitude), lng = Number(data?.longitude)
  return Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null
}

/** A channel partner by their share code (the no-login registration link, /b/CODE). Active partners only. */
export async function partnerByCode(db: Db, code: string) {
  const { data } = await db.from('channel_partners').select('id, org_id, firm_name, status').eq('share_code', code).maybeSingle()
  return data && data.status === 'active' ? { id: data.id as string, orgId: data.org_id as string, firmName: data.firm_name as string } : null
}

export interface LeadSpatial {
  units: { unitId: string; unitNumber: string; projectId: string; projectName: string; status: string; source: string }[]
  partner: { name: string; lockedUntil: string; active: boolean } | null
  shares: { id: string; createdAt: string; views: number; lastViewedAt: string | null }[]
}

export async function leadSpatial(db: Db, orgId: string, leadId: string, now = new Date()): Promise<LeadSpatial> {
  const [{ data: links }, { data: attr }, { data: shares }] = await Promise.all([
    db.from('lead_unit_links').select('unit_id, source, unit:inventory_items(unit_number, status, project_id, project:projects(name))').eq('org_id', orgId).eq('lead_id', leadId),
    db.from('lead_partner_attributions').select('locked_until, partner:channel_partners(firm_name)').eq('org_id', orgId).eq('lead_id', leadId).maybeSingle(),
    db.from('lead_map_shares').select('id, created_at, view_count, last_viewed_at').eq('org_id', orgId).eq('lead_id', leadId).order('created_at', { ascending: false }).limit(5),
  ])
  type L = { unit_id: string; source: string; unit: { unit_number: string; status: string; project_id: string; project: { name: string } | null } | null }
  const a = attr as unknown as { locked_until: string; partner: { firm_name: string } | null } | null
  return {
    units: ((links ?? []) as unknown as L[]).filter((l) => l.unit).map((l) => ({ unitId: l.unit_id, unitNumber: l.unit!.unit_number, projectId: l.unit!.project_id, projectName: l.unit!.project?.name ?? '', status: l.unit!.status, source: l.source })),
    partner: a ? { name: a.partner?.firm_name ?? 'Channel partner', lockedUntil: a.locked_until, active: new Date(a.locked_until) > now } : null,
    shares: ((shares ?? []) as { id: string; created_at: string; view_count: number; last_viewed_at: string | null }[]).map((s) => ({ id: s.id, createdAt: s.created_at, views: s.view_count, lastViewedAt: s.last_viewed_at })),
  }
}
