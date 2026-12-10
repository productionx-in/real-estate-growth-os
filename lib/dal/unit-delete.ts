// lib/dal/unit-delete.ts — delete units (one or many). Only an ACTIVE booking, hold or blocking, or a sold unit,
// stops a delete (migration 20260134); a unit linked to a plot map is unlinked (the shape stays, "unlinked"); a unit
// with past cancelled bookings is archived so that history keeps its unit. Owners and admins only — the routes
// authorise first; the database function scopes every unit to the organisation.
import { createServiceClient } from '@/lib/supabase/server'

export type UnitDeleteBlocker =
  | { reason: 'active_booking'; booking_id: string; booking_number: string; booking_status: string }
  | { reason: 'active_hold' } | { reason: 'active_blocking' } | { reason: 'sold' }

export type UnitDeleteResult =
  | { result: 'deleted' | 'archived'; unit_number: string; unlinked_shapes: number }
  | { result: 'blocked'; unit_number: string; blocker: UnitDeleteBlocker }

export function blockerMessage(unit: string, b: UnitDeleteBlocker): string {
  switch (b.reason) {
    case 'active_booking': return `Unit ${unit} has an active booking (${b.booking_number}). Cancel the booking first.`
    case 'active_hold': return `Unit ${unit} is on hold for a buyer. Release the hold first.`
    case 'active_blocking': return `Unit ${unit} is blocked. Make it available first.`
    case 'sold': return `Unit ${unit} is sold and is kept as a record.`
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rpc = { rpc: (f: string, a: Record<string, unknown>) => any }

export async function deleteUnit(orgId: string, unitId: string, actorProfileId: string): Promise<UnitDeleteResult | { result: 'not_found' }> {
  const { data, error } = await (createServiceClient() as unknown as Rpc).rpc('delete_inventory_unit', { p_unit: unitId, p_org: orgId, p_actor: actorProfileId })
  if (error) {
    if (/not found/.test(error.message)) return { result: 'not_found' }
    throw new Error(error.message)
  }
  return data as UnitDeleteResult
}

export interface BulkDeleteSummary {
  deleted: number
  archived: number
  unlinkedShapes: number
  skipped: { id: string; unit: string; message: string; bookingId?: string }[]
}

/** Delete many units; units that are still in use are skipped and reported, never forced. */
export async function bulkDeleteUnits(orgId: string, unitIds: string[], actorProfileId: string): Promise<BulkDeleteSummary> {
  const out: BulkDeleteSummary = { deleted: 0, archived: 0, unlinkedShapes: 0, skipped: [] }
  for (const id of [...new Set(unitIds)]) {
    const r = await deleteUnit(orgId, id, actorProfileId)
    if (r.result === 'not_found') { out.skipped.push({ id, unit: '—', message: 'Not found in this workspace.' }); continue }
    if (r.result === 'blocked') {
      out.skipped.push({ id, unit: r.unit_number, message: blockerMessage(r.unit_number, r.blocker), bookingId: r.blocker.reason === 'active_booking' ? r.blocker.booking_id : undefined })
      continue
    }
    if (r.result === 'deleted') out.deleted++; else out.archived++
    out.unlinkedShapes += r.unlinked_shapes
  }
  return out
}

export interface BulkEdit {
  category?: 'apartments' | 'plotted_developments' | 'commercial_sale' | 'villas_gated_communities' | 'mixed_use'
  bhk_config?: string | null
  commercial_asset_type?: string | null
  /** One of the eight facings, or null to clear it. */
  facing?: string | null
}

export interface BulkEditSummary { updated: number; skipped: { id: string; unit: string; message: string }[] }

/** Change the category or type of many units in one workspace. A category may differ from its project's only in a
 *  mixed-use project (the database refuses otherwise); those units are skipped with the reason. */
export async function bulkEditUnits(orgId: string, unitIds: string[], edit: BulkEdit): Promise<BulkEditSummary> {
  const db = createServiceClient()
  const out: BulkEditSummary = { updated: 0, skipped: [] }
  const ids = [...new Set(unitIds)]
  const { data: units } = await db.from('inventory_items').select('id, unit_number, project_id, projects(category)').eq('org_id', orgId).in('id', ids)
  const found = new Map((units ?? []).map((u) => [u.id, u]))
  const patch: { category?: NonNullable<BulkEdit['category']>; bhk_config?: string | null; commercial_asset_type?: string | null; facing?: string | null } = {}
  if (edit.category !== undefined) patch.category = edit.category
  if (edit.bhk_config !== undefined) patch.bhk_config = edit.bhk_config?.trim() || null
  if (edit.commercial_asset_type !== undefined) patch.commercial_asset_type = edit.commercial_asset_type?.trim() || null
  if (edit.facing !== undefined) patch.facing = edit.facing || null
  const ok: string[] = []
  for (const id of ids) {
    const u = found.get(id)
    if (!u) { out.skipped.push({ id, unit: '—', message: 'Not found in this workspace.' }); continue }
    const projCat = (u.projects as { category?: string } | null)?.category
    if (edit.category && projCat && projCat !== 'mixed_use' && projCat !== edit.category) {
      out.skipped.push({ id, unit: u.unit_number, message: `Its project is not mixed-use; change the project's category instead.` })
      continue
    }
    ok.push(id)
  }
  if (ok.length && Object.keys(patch).length) {
    const { data, error } = await db.from('inventory_items').update(patch).eq('org_id', orgId).in('id', ok).select('id')
    if (error) {
      for (const id of ok) out.skipped.push({ id, unit: found.get(id)?.unit_number ?? '—', message: 'Could not update this unit.' })
    } else out.updated = data?.length ?? 0
  }
  return out
}
