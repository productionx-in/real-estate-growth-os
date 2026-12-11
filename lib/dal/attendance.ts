// lib/dal/attendance.ts — geo-fenced site attendance (20260150). Server only: the tables have no client privileges.
// Every query is scoped by organisation. State changes go through the SECURITY DEFINER functions, which re-check the
// actor's role and write the audit trail; this file never updates approval or payroll columns directly.
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/lib/supabase/server'
import { teamIdsOf, teamProfileIdsOf } from '@/lib/dal/viewer'
import { authDetails } from '@/lib/dal/team'
import { dispatchOutboundWebhook } from '@/lib/integrations/outbound/dispatcher'
import type { MemberRole } from '@/types/database'
import {
  DEFAULT_GEOFENCE_M, classifyGeo, inScope, reviewScopeOf, validPoint,
  type ApprovalStatus, type GeoStatus, type ReviewScope, type SyncStatus,
} from '@/lib/attendance'
import { DEFAULT_PAYROLL, normalizePayroll, type ExportRow, type PayrollConfig } from '@/lib/attendance/payroll'

// The new tables are not in the generated types yet.
const service = () => createServiceClient() as unknown as SupabaseClient

export interface AttendanceRecord {
  id: string
  org_id: string
  profile_id: string
  project_id: string
  check_in_at: string
  check_out_at: string | null
  check_in_lat: number | null
  check_in_lng: number | null
  distance_from_site_m: number | null
  geo_status: GeoStatus
  work_note: string | null
  approval_status: ApprovalStatus
  reviewed_by: string | null
  reviewed_at: string | null
  review_note: string | null
  payroll_sync_status: SyncStatus
  payroll_synced_at: string | null
  person_name: string
  project_name: string
  reviewer_name: string | null
}

const COLS = 'id, org_id, profile_id, project_id, check_in_at, check_out_at, check_in_lat, check_in_lng, distance_from_site_m, geo_status, work_note, approval_status, reviewed_by, reviewed_at, review_note, payroll_sync_status, payroll_synced_at'

type Raw = Omit<AttendanceRecord, 'person_name' | 'project_name' | 'reviewer_name'>

async function decorate(orgId: string, rows: Raw[]): Promise<AttendanceRecord[]> {
  if (!rows.length) return []
  const db = service()
  const profileIds = [...new Set(rows.flatMap((r) => [r.profile_id, r.reviewed_by].filter(Boolean) as string[]))]
  const projectIds = [...new Set(rows.map((r) => r.project_id))]
  const [{ data: people }, { data: projects }] = await Promise.all([
    db.from('profiles').select('id, full_name').in('id', profileIds),
    db.from('projects').select('id, name').eq('org_id', orgId).in('id', projectIds),
  ])
  const pn = new Map((people ?? []).map((p: { id: string; full_name: string }) => [p.id, p.full_name]))
  const jn = new Map((projects ?? []).map((p: { id: string; name: string }) => [p.id, p.name]))
  return rows.map((r) => ({ ...r, person_name: pn.get(r.profile_id) ?? 'Team member', project_name: jn.get(r.project_id) ?? 'Project', reviewer_name: r.reviewed_by ? pn.get(r.reviewed_by) ?? null : null }))
}

/** Review scope for this person: owners/admins everyone; managers their team(s), or everyone when they lead none. */
export async function reviewScopeFor(orgId: string, role: MemberRole, profileId: string): Promise<ReviewScope> {
  if (role !== 'manager') return reviewScopeOf(role, profileId, null)
  const hasTeam = (await teamIdsOf(orgId, profileId)).length > 0
  return reviewScopeOf(role, profileId, hasTeam ? await teamProfileIdsOf(orgId, profileId) : null)
}

export interface ListFilter {
  scope: ReviewScope
  status?: ApprovalStatus
  projectId?: string | null
  from?: string | null
  to?: string | null
  limit?: number
}

export async function listAttendance(orgId: string, f: ListFilter): Promise<AttendanceRecord[]> {
  let q = service().from('site_attendance_logs').select(COLS).eq('org_id', orgId).order('check_in_at', { ascending: false }).limit(Math.min(f.limit ?? 200, 500))
  if (f.scope !== 'org') q = q.in('profile_id', f.scope.profileIds)
  if (f.status) q = q.eq('approval_status', f.status)
  if (f.projectId) q = q.eq('project_id', f.projectId)
  if (f.from) q = q.gte('check_in_at', f.from)
  if (f.to) q = q.lt('check_in_at', f.to)
  const { data } = await q
  return decorate(orgId, (data ?? []) as Raw[])
}

export async function myAttendance(orgId: string, profileId: string, limit = 30): Promise<AttendanceRecord[]> {
  const { data } = await service().from('site_attendance_logs').select(COLS).eq('org_id', orgId).eq('profile_id', profileId).order('check_in_at', { ascending: false }).limit(limit)
  return decorate(orgId, (data ?? []) as Raw[])
}

export async function openCheckIn(orgId: string, profileId: string): Promise<AttendanceRecord | null> {
  const { data } = await service().from('site_attendance_logs').select(COLS).eq('org_id', orgId).eq('profile_id', profileId).is('check_out_at', null).maybeSingle()
  return data ? (await decorate(orgId, [data as Raw]))[0] : null
}

export async function getAttendance(orgId: string, id: string): Promise<AttendanceRecord | null> {
  const { data } = await service().from('site_attendance_logs').select(COLS).eq('org_id', orgId).eq('id', id).maybeSingle()
  return data ? (await decorate(orgId, [data as Raw]))[0] : null
}

export type CheckInResult =
  | { ok: true; record: AttendanceRecord; geoStatus: GeoStatus; distanceM: number | null; radiusM: number }
  | { ok: false; error: string; status: number }

/** Server-side check-in: the distance and geo status are computed here from the project's coordinates. */
export async function checkIn(orgId: string, profileId: string, input: { projectId: string; lat?: number | null; lng?: number | null; accuracyM?: number | null; workNote?: string | null }): Promise<CheckInResult> {
  const db = service()
  const { data: project } = await db.from('projects').select('id, latitude, longitude, geofence_radius_m').eq('org_id', orgId).eq('id', input.projectId).maybeSingle()
  if (!project) return { ok: false, error: 'Project not found.', status: 404 }
  const radiusM = (project.geofence_radius_m as number | null) ?? DEFAULT_GEOFENCE_M
  const fix = validPoint({ lat: input.lat ?? undefined, lng: input.lng ?? undefined }) ? { lat: input.lat as number, lng: input.lng as number } : null
  const site = project.latitude != null && project.longitude != null ? { lat: Number(project.latitude), lng: Number(project.longitude) } : null
  const geo = classifyGeo(fix, site, radiusM)
  // A fix without a project location is still stored (the reviewer sees where they were); distance is unknown.
  const keepFix = !!fix && geo.geoStatus !== 'no_gps'
  const { data, error } = await db.from('site_attendance_logs').insert({
    org_id: orgId, profile_id: profileId, project_id: input.projectId,
    geo_status: geo.geoStatus, distance_from_site_m: geo.distanceM,
    check_in_lat: keepFix ? fix!.lat : null, check_in_lng: keepFix ? fix!.lng : null,
    check_in_accuracy_m: keepFix && input.accuracyM != null ? Math.round(input.accuracyM) : null,
    work_note: input.workNote?.trim() || null,
  }).select(COLS).single()
  if (error) {
    if (error.code === '23505') return { ok: false, error: 'You are already checked in. Check out first.', status: 409 }
    if (/not an active member/.test(error.message)) return { ok: false, error: 'Your membership is not active.', status: 403 }
    return { ok: false, error: 'Could not save the check-in.', status: 400 }
  }
  return { ok: true, record: (await decorate(orgId, [data as Raw]))[0], geoStatus: geo.geoStatus, distanceM: geo.distanceM, radiusM }
}

export async function checkOut(orgId: string, profileId: string, workNote?: string | null): Promise<{ ok: true; record: AttendanceRecord } | { ok: false; error: string; status: number }> {
  const open = await openCheckIn(orgId, profileId)
  if (!open) return { ok: false, error: 'You are not checked in.', status: 409 }
  const patch: Record<string, unknown> = { check_out_at: new Date().toISOString() }
  if (workNote?.trim()) patch.work_note = workNote.trim()
  const { data, error } = await service().from('site_attendance_logs').update(patch).eq('org_id', orgId).eq('id', open.id).eq('profile_id', profileId).is('check_out_at', null).select(COLS).maybeSingle()
  if (error || !data) return { ok: false, error: 'Could not check out.', status: 400 }
  return { ok: true, record: (await decorate(orgId, [data as Raw]))[0] }
}

interface TransitionOut { id: string; event: string; webhook_event: 'attendance.approved' | 'attendance.reverted' | null; from_status: ApprovalStatus; to_status: ApprovalStatus; from_sync_status: SyncStatus; to_sync_status: SyncStatus }

function rpcError(message: string): { error: string; status: number } {
  if (/not allowed|only an owner|cannot review your own|only approved/.test(message)) return { error: message.replace(/^site_attendance: /, ''), status: 403 }
  if (/reason is required/.test(message)) return { error: 'Add a reason.', status: 400 }
  if (/not found/.test(message)) return { error: 'Record not found.', status: 404 }
  if (/already|cannot move/.test(message)) return { error: message.replace(/^site_attendance: /, '').replace(/^./, (c) => c.toUpperCase()), status: 409 }
  return { error: 'Could not save the decision.', status: 400 }
}

export type DecideResult = { ok: true; result: TransitionOut; record: AttendanceRecord } | { ok: false; error: string; status: number }

/**
 * Approve, reject or revert. The caller has already checked the person may review this record (scope); the
 * database re-checks the role, row-locks, enforces revert rules, flips payroll sync and writes the audit row.
 * Approvals and reversals are then emitted as signed webhook events (best effort — the decision is already saved).
 */
export async function decideAttendance(orgId: string, actorProfileId: string, id: string, to: ApprovalStatus, reason?: string | null): Promise<DecideResult> {
  const { data, error } = await service().rpc('site_attendance_transition', { p_org: orgId, p_log: id, p_actor: actorProfileId, p_to: to, p_reason: reason ?? null })
  if (error) return { ok: false, ...rpcError(error.message) }
  const result = data as TransitionOut
  const record = await getAttendance(orgId, id)
  if (!record) return { ok: false, error: 'Record not found.', status: 404 }
  if (result.webhook_event) await emitAttendanceEvent(orgId, result.webhook_event, record, result).catch(() => undefined)
  return { ok: true, result, record }
}

export async function setSyncStatus(orgId: string, actorProfileId: string, id: string, to: 'not_synced' | 'queued' | 'synced') {
  const { data, error } = await service().rpc('site_attendance_mark_sync', { p_org: orgId, p_log: id, p_actor: actorProfileId, p_to: to })
  if (error) return { ok: false as const, ...rpcError(error.message) }
  return { ok: true as const, result: data as { id: string; event: string; to_sync_status: SyncStatus } }
}

export function attendanceEventPayload(record: AttendanceRecord, result: Pick<TransitionOut, 'from_status' | 'to_status' | 'from_sync_status'>) {
  return {
    attendanceId: record.id, personId: record.profile_id, personName: record.person_name, projectId: record.project_id, projectName: record.project_name,
    checkInAt: record.check_in_at, checkOutAt: record.check_out_at, geoStatus: record.geo_status, distanceFromSiteM: record.distance_from_site_m,
    approvalStatus: record.approval_status, previousStatus: result.from_status, reviewedBy: record.reviewer_name, reviewedAt: record.reviewed_at, reviewNote: record.review_note,
    // Reversals tell payroll which earlier submission to undo.
    ...(result.from_sync_status === 'synced' || result.from_sync_status === 'queued' ? { previouslySentToPayroll: true } : {}),
  }
}

export async function emitAttendanceEvent(orgId: string, eventType: 'attendance.approved' | 'attendance.reverted', record: AttendanceRecord, result: Pick<TransitionOut, 'from_status' | 'to_status' | 'from_sync_status'>) {
  const cfg = await getPayrollConfig(orgId)
  if (!cfg.webhookEnabled) return
  await dispatchOutboundWebhook({ orgId, eventType, payload: attendanceEventPayload(record, result) })
}

export async function auditTrail(orgId: string, id: string) {
  const db = service()
  const { data } = await db.from('site_attendance_audit_logs').select('id, event, actor_profile_id, from_status, to_status, from_sync_status, to_sync_status, reason, created_at').eq('org_id', orgId).eq('log_id', id).order('created_at').order('id')
  const rows = (data ?? []) as Array<{ actor_profile_id: string | null } & Record<string, unknown>>
  const ids = [...new Set(rows.map((r) => r.actor_profile_id).filter(Boolean) as string[])]
  const { data: people } = ids.length ? await db.from('profiles').select('id, full_name').in('id', ids) : { data: [] }
  const pn = new Map((people ?? []).map((p: { id: string; full_name: string }) => [p.id, p.full_name]))
  return rows.map((r) => ({ ...r, actor_name: r.actor_profile_id ? pn.get(r.actor_profile_id) ?? null : null }))
}

// ── Payroll configuration and export ────────────────────────────────────────────────────────────────────────
export async function getPayrollConfig(orgId: string): Promise<PayrollConfig> {
  const { data } = await service().from('org_settings').select('payroll').eq('org_id', orgId).maybeSingle()
  return data ? normalizePayroll((data as { payroll: unknown }).payroll) : DEFAULT_PAYROLL
}

export async function savePayrollConfig(orgId: string, patch: Partial<PayrollConfig>): Promise<PayrollConfig | null> {
  const next = normalizePayroll({ ...(await getPayrollConfig(orgId)), ...patch })
  const { error } = await service().from('org_settings').upsert({ org_id: orgId, payroll: next }, { onConflict: 'org_id' })
  return error ? null : next
}

/** Approved records only, not already sent to payroll, within scope. */
export async function exportableRows(orgId: string, f: { from?: string | null; to?: string | null; projectId?: string | null; includeSent?: boolean }): Promise<{ rows: ExportRow[]; ids: string[] }> {
  let q = service().from('site_attendance_logs').select(COLS).eq('org_id', orgId).eq('approval_status', 'approved').not('check_out_at', 'is', null).order('check_in_at').limit(5000)
  // Records awaiting a payroll correction (reverted_needs_sync) are held back until an admin confirms the correction.
  q = f.includeSent ? q.in('payroll_sync_status', ['not_synced', 'queued', 'synced']) : q.eq('payroll_sync_status', 'not_synced')
  if (f.projectId) q = q.eq('project_id', f.projectId)
  if (f.from) q = q.gte('check_in_at', f.from)
  if (f.to) q = q.lt('check_in_at', f.to)
  const { data } = await q
  const records = await decorate(orgId, (data ?? []) as Raw[])
  const db = service()
  const { data: profs } = records.length ? await db.from('profiles').select('id, auth_user_id, phone').in('id', [...new Set(records.map((r) => r.profile_id))]) : { data: [] }
  const byId = new Map((profs ?? []).map((p: { id: string; auth_user_id: string; phone: string | null }) => [p.id, p]))
  const details = await authDetails([...byId.values()].map((p) => p.auth_user_id))
  const rows: ExportRow[] = records.map((r) => {
    const p = byId.get(r.profile_id)
    return {
      id: r.id, employeeName: r.person_name, employeeEmail: p ? details.get(p.auth_user_id)?.email ?? null : null, employeePhone: p?.phone ?? null,
      projectName: r.project_name, checkInAt: r.check_in_at, checkOutAt: r.check_out_at, workNote: r.work_note, geoStatus: r.geo_status,
      distanceM: r.distance_from_site_m, reviewedBy: r.reviewer_name, syncStatus: r.payroll_sync_status,
    }
  })
  return { rows, ids: records.map((r) => r.id) }
}

export { inScope }
