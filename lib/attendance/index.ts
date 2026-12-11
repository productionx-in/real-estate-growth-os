// lib/attendance/index.ts — pure rules for geo-fenced site attendance (20260150). No I/O here: the DAL and the
// database enforce the same rules; this module is what the UI and the unit tests use.
import type { MemberRole } from '@/types/database'

export type GeoStatus = 'in_zone' | 'out_of_zone' | 'no_gps'
export type ApprovalStatus = 'pending' | 'approved' | 'rejected'
export type SyncStatus = 'not_synced' | 'queued' | 'synced' | 'reverted_needs_sync'

export const DEFAULT_GEOFENCE_M = 300

export interface Point { lat: number; lng: number }

/** Great-circle distance in metres (Haversine). */
export function haversineMetres(a: Point, b: Point): number {
  const R = 6_371_000
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))))
}

export function validPoint(p: { lat?: unknown; lng?: unknown } | null | undefined): p is Point {
  return !!p && typeof p.lat === 'number' && typeof p.lng === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lng)
    && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180
}

export interface GeoResult { geoStatus: GeoStatus; distanceM: number | null }

/**
 * The server decides the geo status — never the phone. No fix, or a project without coordinates, is `no_gps`
 * (still allowed, flagged for the reviewer). A fix beyond the project's radius is `out_of_zone`.
 */
export function classifyGeo(fix: Point | null | undefined, site: Point | null | undefined, radiusM: number = DEFAULT_GEOFENCE_M): GeoResult {
  if (!validPoint(fix) || !validPoint(site)) return { geoStatus: 'no_gps', distanceM: null }
  const d = haversineMetres(fix, site)
  return { geoStatus: d <= radiusM ? 'in_zone' : 'out_of_zone', distanceM: d }
}

export const GEO_LABEL: Record<GeoStatus, string> = { in_zone: 'On site', out_of_zone: 'Outside site zone', no_gps: 'No location' }
export const APPROVAL_LABEL: Record<ApprovalStatus, string> = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' }
export const SYNC_LABEL: Record<SyncStatus, string> = {
  not_synced: 'Not sent to payroll', queued: 'Queued for payroll', synced: 'Sent to payroll', reverted_needs_sync: 'Reverted — payroll needs update',
}

export function formatDistance(m: number | null | undefined): string {
  if (m == null) return '—'
  return m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`
}

// ── Roles ──────────────────────────────────────────────────────────────────────────────────────────────────
export const REVIEW_ROLES: readonly MemberRole[] = ['owner', 'admin', 'manager']
export const OVERRIDE_ROLES: readonly MemberRole[] = ['owner', 'admin']
export const canReviewAttendance = (r: MemberRole | null | undefined) => !!r && REVIEW_ROLES.includes(r)
export const canOverrideAttendance = (r: MemberRole | null | undefined) => !!r && OVERRIDE_ROLES.includes(r)
/** Who may check in: everyone who works on site, i.e. every role except read-only. */
export const canCheckIn = (r: MemberRole | null | undefined) => !!r && r !== 'readonly'

/**
 * Whose records a reviewer sees. Owners and admins: everyone. A manager: their team(s)' members, or the whole
 * organisation when they are in no team. Anyone else: only themselves (the "mine" list).
 */
export type ReviewScope = 'org' | { profileIds: string[] }

export function reviewScopeOf(role: MemberRole, selfId: string, teamMemberIds: string[] | null): ReviewScope {
  if (role === 'owner' || role === 'admin') return 'org'
  if (role === 'manager') return teamMemberIds && teamMemberIds.length ? { profileIds: [...new Set([selfId, ...teamMemberIds])] } : 'org'
  return { profileIds: [selfId] }
}

export function inScope(scope: ReviewScope, profileId: string): boolean {
  return scope === 'org' || scope.profileIds.includes(profileId)
}

// ── Decisions (mirrors site_attendance_transition so the UI only offers what the database will accept) ───────
export interface DecisionInput {
  role: MemberRole
  actorId: string
  record: { profile_id: string; approval_status: ApprovalStatus }
  to: ApprovalStatus
  reason?: string | null
}
export type DecisionCheck = { ok: true; revert: boolean } | { ok: false; error: string }

export function checkDecision({ role, actorId, record, to, reason }: DecisionInput): DecisionCheck {
  if (!canReviewAttendance(role)) return { ok: false, error: 'Only owners, admins and managers review attendance.' }
  if (record.approval_status === to) return { ok: false, error: `Already ${to}.` }
  const revert = record.approval_status !== 'pending'
  if (revert && !canOverrideAttendance(role)) return { ok: false, error: 'Only an owner or admin can change a decision that was already made.' }
  if (role === 'manager' && record.profile_id === actorId) return { ok: false, error: 'You cannot review your own attendance.' }
  if ((revert || to === 'rejected') && !(reason ?? '').trim()) return { ok: false, error: 'Add a reason.' }
  return { ok: true, revert }
}

/** Decisions a reviewer can take on a record from its current state. */
export function availableDecisions(role: MemberRole, actorId: string, record: { profile_id: string; approval_status: ApprovalStatus }): ApprovalStatus[] {
  return (['pending', 'approved', 'rejected'] as ApprovalStatus[]).filter((to) => checkDecision({ role, actorId, record, to, reason: 'x' }).ok)
}

/** Pending or rejected attendance never goes to payroll; approved only, and not already sent (or awaiting a payroll correction). */
export function payrollEligible(r: { approval_status: ApprovalStatus; payroll_sync_status: SyncStatus }): boolean {
  return r.approval_status === 'approved' && r.payroll_sync_status === 'not_synced'
}

export function workedMinutes(r: { check_in_at: string; check_out_at: string | null }): number | null {
  if (!r.check_out_at) return null
  return Math.max(0, Math.round((Date.parse(r.check_out_at) - Date.parse(r.check_in_at)) / 60_000))
}

export function formatDuration(mins: number | null): string {
  if (mins == null) return 'Still on site'
  const h = Math.floor(mins / 60), m = mins % 60
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
}
