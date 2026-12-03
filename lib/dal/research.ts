// lib/dal/research.ts — Console → Research & client data (migration 20260128).
//
// Who may see it: the Platform Owner always; any other staff member only with an active grant in
// platform_staff_capabilities (researchDataView to look, researchDataExport to download as well), which only the
// Platform Owner gives and takes away (Console → Staff). Every function checks this itself, on the server.
//
// Research rows come only from the research_leads view: anonymised attributes from workspaces where the owner
// switched sharing on AND Production X recorded the signed agreement. The selected columns are fixed
// (RESEARCH_COLUMNS), so a personal-data column can never be read here even if the view gained one.
// Every export, agreement change and grant change is written to platform_audit_logs (filters and row count, never
// row contents).
import crypto from 'node:crypto'
import { toCsv } from '@/lib/utils/csv'
import type { Actor, Db, Result } from '@/lib/platform/portal'
import {
  ClientFilters, EXPORT_MAX, LeadFilters, PAGE_SIZE, RESEARCH_COLUMNS, clientCsvRow, filterSummary, researchCsvRow,
  type ClientFiltersT, type ClientRow, type LeadFiltersT, type ResearchRow,
} from '@/lib/research/schema'

export type Capability = 'researchDataView' | 'researchDataExport'
export const CAPABILITIES: Capability[] = ['researchDataView', 'researchDataExport']
const fail = (error: string, status: number): Result<never> => ({ success: false, error, status })

async function audit(db: Db, actor: Actor, action: string, type: string, id: string, metadata: Record<string, unknown>) {
  const { error } = await db.from('platform_audit_logs').insert({ actor_user_id: actor.userId, actor_role: actor.role, action, target_entity_type: type, target_entity_id: id, metadata })
  if (error) throw new Error(`audit failed: ${error.message}`)
}

/** What this staff member may do with research data. The Platform Owner always may; others need a grant. */
export async function researchAccess(db: Db, actor: Actor): Promise<{ view: boolean; export: boolean }> {
  if (actor.role === 'super_admin') return { view: true, export: true }
  const { data, error } = await db.from('platform_staff_capabilities').select('capability').eq('user_id', actor.userId).is('revoked_at', null)
  if (error) return { view: false, export: false }
  const caps = new Set(((data ?? []) as { capability: string }[]).map((r) => r.capability))
  // Exporting is looking too: a download grant without the view grant is not usable.
  const view = caps.has('researchDataView')
  return { view, export: view && caps.has('researchDataExport') }
}

// ── Research leads ───────────────────────────────────────────────────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function leadQuery(db: Db, f: LeadFiltersT, count: boolean): any {
  let q = db.from('research_leads').select(RESEARCH_COLUMNS.join(', '), count ? { count: 'exact' } : undefined)
  if (f.clientType.length) q = q.in('client_type', f.clientType)
  if (f.org) q = q.eq('org_id', f.org)
  if (f.source.length) q = q.in('lead_source', f.source)
  if (f.propertyType.length) q = q.in('property_type', f.propertyType)
  if (f.configuration) q = q.ilike('configuration', `%${f.configuration.replace(/[%_\\]/g, '\\$&')}%`)
  if (f.areaBand.length) q = q.in('area_band', f.areaBand)
  if (f.budgetBand.length) q = q.in('budget_band', f.budgetBand)
  if (f.facing) q = q.ilike('facing', `%${f.facing.replace(/[%_\\]/g, '\\$&')}%`)
  if (f.corridor) q = q.or(`corridor.ilike.%${f.corridor.replace(/[%_\\,()]/g, '')}%,city.ilike.%${f.corridor.replace(/[%_\\,()]/g, '')}%`)
  if (f.stage.length) q = q.in('stage', f.stage)
  if (f.response.length) q = q.in('response_band', f.response)
  if (f.siteVisit.length) q = q.in('site_visit', f.siteVisit)
  if (f.from) q = q.gte('created_on', f.from)
  if (f.to) q = q.lte('created_on', f.to)
  q = q.order(f.sort, { ascending: f.dir === 'asc', nullsFirst: false })
  if (f.sort !== 'created_on') q = q.order('created_on', { ascending: false })
  return q.order('research_id', { ascending: true })
}

export async function listResearchLeads(db: Db, actor: Actor, raw: unknown): Promise<Result<{ rows: ResearchRow[]; total: number; filters: LeadFiltersT; pageSize: number }>> {
  if (!(await researchAccess(db, actor)).view) return fail('You do not have access to research data. The Platform Owner can grant it in Console → Staff.', 403)
  const parsed = LeadFilters.safeParse(raw ?? {})
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid filters', 400)
  const f = parsed.data
  const from = (f.page - 1) * PAGE_SIZE
  const { data, count, error } = await leadQuery(db, f, true).range(from, from + PAGE_SIZE - 1)
  if (error) return fail('Could not load research data.', 500)
  return { success: true, data: { rows: (data ?? []) as ResearchRow[], total: count ?? 0, filters: f, pageSize: PAGE_SIZE } }
}

/** Google Sheets-ready CSV (UTF-8 with BOM, formula-safe) of the current filters and sort. Audited. */
export async function exportResearchLeads(db: Db, actor: Actor, raw: unknown): Promise<Result<{ csv: string; rows: number; capped: boolean }>> {
  if (!(await researchAccess(db, actor)).export) return fail('You do not have permission to export research data.', 403)
  const parsed = LeadFilters.safeParse(raw ?? {})
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid filters', 400)
  const rows: ResearchRow[] = []
  for (let from = 0; from < EXPORT_MAX; from += 1000) {
    const { data, error } = await leadQuery(db, parsed.data, false).range(from, Math.min(from + 999, EXPORT_MAX - 1))
    if (error) return fail('Could not export research data.', 500)
    rows.push(...((data ?? []) as ResearchRow[]))
    if (!data || data.length < 1000) break
  }
  const capped = rows.length >= EXPORT_MAX
  await audit(db, actor, 'research.leads_exported', 'research_export', crypto.randomUUID(), { filters: filterSummary(parsed.data), rows: rows.length, capped })
  return { success: true, data: { csv: '﻿' + toCsv(rows.map(researchCsvRow)), rows: rows.length, capped } }
}

/** Opted-in workspaces, for the Client filter on the Research leads tab. */
export async function researchClients(db: Db, actor: Actor): Promise<{ id: string; name: string }[]> {
  if (!(await researchAccess(db, actor)).view) return []
  const { data } = await db.from('platform_client_directory').select('org_id, name').eq('research_active', true).order('name')
  return ((data ?? []) as { org_id: string; name: string }[]).map((r) => ({ id: r.org_id, name: r.name }))
}

// ── Clients ──────────────────────────────────────────────────────────────────────────────────
const CLIENT_COLUMNS = 'org_id, name, client_type, plan, lifecycle_state, onboarded_at, city, active_projects, owner_name, owner_email, owner_phone, research_opt_in, research_agreement_ref, research_active'
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function clientQuery(db: Db, f: ClientFiltersT, count: boolean): any {
  let q = db.from('platform_client_directory').select(CLIENT_COLUMNS, count ? { count: 'exact' } : undefined)
  if (f.clientType.length) q = q.in('client_type', f.clientType)
  if (f.q) { const t = f.q.replace(/[%_\\,()]/g, ''); q = q.or(`name.ilike.%${t}%,city.ilike.%${t}%,owner_name.ilike.%${t}%`) }
  if (f.research === 'active') q = q.eq('research_active', true)
  if (f.research === 'off') q = q.eq('research_opt_in', false).is('research_agreement_ref', null)
  if (f.research === 'pending') q = q.eq('research_active', false).or('research_opt_in.eq.true,research_agreement_ref.not.is.null')
  return q.order(f.sort, { ascending: f.dir === 'asc', nullsFirst: false }).order('org_id')
}

export async function listClients(db: Db, actor: Actor, raw: unknown): Promise<Result<{ rows: ClientRow[]; total: number; filters: ClientFiltersT; pageSize: number }>> {
  if (!(await researchAccess(db, actor)).view) return fail('You do not have access to research data. The Platform Owner can grant it in Console → Staff.', 403)
  const parsed = ClientFilters.safeParse(raw ?? {})
  if (!parsed.success) return fail('Invalid filters', 400)
  const f = parsed.data, from = (f.page - 1) * PAGE_SIZE
  const { data, count, error } = await clientQuery(db, f, true).range(from, from + PAGE_SIZE - 1)
  if (error) return fail('Could not load clients.', 500)
  return { success: true, data: { rows: (data ?? []) as ClientRow[], total: count ?? 0, filters: f, pageSize: PAGE_SIZE } }
}

export async function exportClients(db: Db, actor: Actor, raw: unknown): Promise<Result<{ csv: string; rows: number }>> {
  if (!(await researchAccess(db, actor)).export) return fail('You do not have permission to export client data.', 403)
  const parsed = ClientFilters.safeParse(raw ?? {})
  if (!parsed.success) return fail('Invalid filters', 400)
  const { data, error } = await clientQuery(db, parsed.data, false).range(0, 9999)
  if (error) return fail('Could not export clients.', 500)
  const rows = (data ?? []) as ClientRow[]
  await audit(db, actor, 'research.clients_exported', 'research_export', crypto.randomUUID(), { filters: filterSummary(parsed.data), rows: rows.length })
  return { success: true, data: { csv: '﻿' + toCsv(rows.map(clientCsvRow)), rows: rows.length } }
}

// ── Agreement (Production X side of consent) ─────────────────────────────────────────────────
/** Record or clear the signed research agreement. Platform Owner only; audited in both logs by the database. */
export async function setAgreement(db: Db, actor: Actor & { label?: string }, orgId: string, ref: string | null): Promise<Result<{ active: boolean }>> {
  if (actor.role !== 'super_admin') return fail('Only the Platform Owner records research agreements.', 403)
  const clean = ref?.trim() || null
  if (clean && (clean.length < 3 || clean.length > 120)) return fail('The agreement reference must be 3 to 120 characters.', 400)
  const { error } = await db.rpc('set_research_agreement', { p_org: orgId, p_ref: clean, p_actor: actor.userId, p_actor_role: actor.role, p_actor_label: actor.label ?? 'Production X' })
  if (error) return fail(/no such workspace/.test(error.message) ? 'Workspace not found.' : 'Could not save the agreement.', /no such/.test(error.message) ? 404 : 500)
  const { data } = await db.from('organisations').select('research_opt_in, research_agreement_ref').eq('id', orgId).maybeSingle()
  const o = data as { research_opt_in: boolean; research_agreement_ref: string | null } | null
  return { success: true, data: { active: !!(o?.research_opt_in && o.research_agreement_ref) } }
}

// ── Staff grants (Console → Staff) ───────────────────────────────────────────────────────────
export async function listGrants(db: Db, actor: Actor): Promise<Map<string, Set<Capability>>> {
  const out = new Map<string, Set<Capability>>()
  if (actor.role !== 'super_admin') return out
  const { data } = await db.from('platform_staff_capabilities').select('user_id, capability').is('revoked_at', null)
  for (const r of (data ?? []) as { user_id: string; capability: Capability }[]) {
    if (!out.has(r.user_id)) out.set(r.user_id, new Set())
    out.get(r.user_id)!.add(r.capability)
  }
  return out
}

/** Grant or take away a research permission. Platform Owner only; a grant needs an active staff account. */
export async function setGrant(db: Db, actor: Actor, userId: string, capability: Capability, on: boolean): Promise<Result<{ on: boolean }>> {
  if (actor.role !== 'super_admin') return fail('Only the Platform Owner gives or takes away research access.', 403)
  if (!CAPABILITIES.includes(capability)) return fail('Unknown permission.', 400)
  const { data: staff } = await db.from('platform_users').select('role, is_active').eq('user_id', userId).maybeSingle()
  const s = staff as { role: string; is_active: boolean } | null
  if (!s) return fail('That person is not a staff member.', 404)
  if (s.role === 'super_admin') return fail('The Platform Owner always has research access.', 400)
  if (on && !s.is_active) return fail('That staff account is deactivated.', 400)
  const { data: current } = await db.from('platform_staff_capabilities').select('id').eq('user_id', userId).eq('capability', capability).is('revoked_at', null).maybeSingle()
  const existing = current as { id: string } | null
  if (on && existing) return { success: true, data: { on: true } }
  if (!on && !existing) return { success: true, data: { on: false } }
  if (on) {
    const { error } = await db.from('platform_staff_capabilities').insert({ user_id: userId, capability, granted_by: actor.userId })
    if (error) return fail('Could not grant access.', 500)
  } else {
    const { error } = await db.from('platform_staff_capabilities').update({ revoked_at: new Date().toISOString(), revoked_by: actor.userId }).eq('id', existing!.id)
    if (error) return fail('Could not remove access.', 500)
  }
  await audit(db, actor, on ? 'research.access_granted' : 'research.access_revoked', 'platform_user', userId, { capability })
  // Taking away "view" also takes away "export" (export without view is not usable, and must not linger).
  if (!on && capability === 'researchDataView') await setGrant(db, actor, userId, 'researchDataExport', false)
  return { success: true, data: { on } }
}
