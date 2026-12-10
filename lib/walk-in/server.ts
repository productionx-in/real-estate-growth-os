// lib/walk-in/server.ts — the server side of the site walk-in QR check-in. Every function takes a service-role client and
// is scoped by workspace: a staff caller's workspace comes from their session, a visitor's from the link's own row.
// A walk-in becomes (or finds) a lead through the normal intake (dedupe, routing to the on-duty rep, timing), then a
// checked-in site visit so it shows in Today and reports. A repeat visitor keeps their current owner.
import type { SupabaseClient } from '@supabase/supabase-js'
import { processInboundLead } from '@/lib/integrations/inbound'
import { normalizePhone } from '@/lib/integrations/deduplication'
import { firstNameOf, hashWalkInToken, newWalkInToken, WALK_IN_LABEL_MAX } from '@/lib/walk-in/walk-in'

type Db = SupabaseClient

export interface WalkInLink { id: string; label: string; created_at: string; revoked_at: string | null }

export async function createWalkInLink(db: Db, a: { orgId: string; projectId: string; profileId: string; label?: string }): Promise<{ ok: true; id: string; token: string } | { ok: false; error: string }> {
  const token = newWalkInToken()
  const label = (a.label ?? '').trim().slice(0, WALK_IN_LABEL_MAX) || 'Sales lounge'
  const { data, error } = await db.from('walk_in_links')
    .insert({ org_id: a.orgId, project_id: a.projectId, token_hash: hashWalkInToken(token), label, created_by: a.profileId })
    .select('id').single()
  if (error || !data) return { ok: false, error: /not in this workspace/.test(error?.message ?? '') ? 'That project is not in this workspace.' : 'Could not make the QR code.' }
  return { ok: true, id: data.id, token }
}

export async function revokeWalkInLink(db: Db, a: { orgId: string; linkId: string }): Promise<boolean> {
  const { data } = await db.from('walk_in_links').update({ revoked_at: new Date().toISOString() })
    .eq('id', a.linkId).eq('org_id', a.orgId).is('revoked_at', null).select('id')
  return (data?.length ?? 0) > 0
}

export async function listWalkInLinks(db: Db, orgId: string, projectId: string): Promise<WalkInLink[]> {
  const { data } = await db.from('walk_in_links').select('id, label, created_at, revoked_at')
    .eq('org_id', orgId).eq('project_id', projectId).is('revoked_at', null).order('created_at', { ascending: false }).limit(20)
  return data ?? []
}

export interface ResolvedWalkIn { linkId: string; orgId: string; projectId: string; projectName: string; orgName: string; interests: string[] }

/** The link for a token, or null: unknown, revoked and a project that no longer exists all look the same. */
export async function resolveWalkInToken(db: Db, token: string): Promise<ResolvedWalkIn | null> {
  const { data: link } = await db.from('walk_in_links').select('id, org_id, project_id').eq('token_hash', hashWalkInToken(token)).is('revoked_at', null).maybeSingle()
  if (!link) return null
  const [{ data: project }, { data: org }, { data: units }] = await Promise.all([
    db.from('projects').select('name').eq('id', link.project_id).eq('org_id', link.org_id).maybeSingle(),
    db.from('organisations').select('name').eq('id', link.org_id).maybeSingle(),
    db.from('inventory_items').select('bhk_config').eq('project_id', link.project_id).eq('org_id', link.org_id).not('bhk_config', 'is', null).limit(500),
  ])
  if (!project) return null
  const interests = [...new Set((units ?? []).map((u) => String(u.bhk_config ?? '').trim()).filter(Boolean))].sort().slice(0, 12)
  return { linkId: link.id, orgId: link.org_id, projectId: link.project_id, projectName: project.name, orgName: org?.name ?? '', interests }
}

/** Records a walk-in. Returns only what the visitor may be told: the rep's first name. */
export async function recordWalkIn(db: Db, link: ResolvedWalkIn, v: { name: string; phone: string; interest: string | null }): Promise<{ ok: true; repFirstName: string | null; repeat: boolean } | { ok: false }> {
  const norm = normalizePhone(v.phone)
  const { data: existing } = await db.from('leads').select('id, assigned_to').eq('org_id', link.orgId).eq('phone', norm)
    .is('merged_into_id', null).order('created_at', { ascending: true }).limit(1).maybeSingle()
  let leadId = existing?.id ?? null
  let owner: string | null = existing?.assigned_to ?? null
  const repeat = Boolean(existing)
  const note = `Walk-in at ${link.projectName}${v.interest ? ` · interested in ${v.interest}` : ''}`

  if (!leadId) {
    const r = await processInboundLead(link.orgId, {
      provider: 'website_webhook', name: v.name, phone: v.phone, email: null,
      campaignName: `Walk-in: ${link.projectName}`.slice(0, 200), notes: note,
      sourceMetadata: { channel: 'walk_in_qr', walk_in_link_id: link.linkId, ...(v.interest ? { interest: v.interest } : {}) },
    }, { customClient: db as never, projectId: link.projectId, source: 'walk_in' })
    leadId = (r as { leadId?: string }).leadId ?? null
    if (!r.success || !leadId) return { ok: false }
    const { data: lead } = await db.from('leads').select('assigned_to').eq('id', leadId).eq('org_id', link.orgId).maybeSingle()
    owner = lead?.assigned_to ?? null
  } else if (owner) {
    // A repeat visitor stays with their owner; the owner is told through the visit task and this note.
    await db.from('lead_activities').insert({ lead_id: leadId, actor_id: owner, type: 'note_added', note: `Visited again — ${note}`, metadata: { channel: 'walk_in_qr' } })
  }

  const now = new Date().toISOString()
  await db.from('site_visits').insert({
    org_id: link.orgId, project_id: link.projectId, lead_id: leadId, assigned_to: owner,
    scheduled_at: now, status: 'checked_in', checked_in_at: now, notes: note,
  })

  let repFirstName: string | null = null
  if (owner) {
    const { data: rep } = await db.from('profiles').select('full_name').eq('id', owner).maybeSingle()
    repFirstName = firstNameOf(rep?.full_name)
  }
  return { ok: true, repFirstName, repeat }
}

export interface TodayWalkIn { id: string; scheduled_at: string; lead: { id: string; name: string } | null; agent: { full_name: string } | null }

/** Today's walk-ins for a project (India time), newest first. */
export async function todaysWalkIns(db: Db, orgId: string, projectId: string): Promise<TodayWalkIn[]> {
  const day = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10)
  const from = new Date(`${day}T00:00:00+05:30`).toISOString()
  const { data } = await db.from('site_visits')
    .select('id, scheduled_at, lead:leads!inner(id, name, source), agent:profiles!site_visits_assigned_to_fkey(full_name)')
    .eq('org_id', orgId).eq('project_id', projectId).eq('status', 'checked_in').eq('lead.source', 'walk_in').gte('scheduled_at', from)
    .order('scheduled_at', { ascending: false }).limit(100)
  return (data ?? []) as unknown as TodayWalkIn[]
}
