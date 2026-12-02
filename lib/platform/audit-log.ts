// lib/platform/audit-log.ts — reading the platform audit log with filters (console page and CSV export). Server only;
// callers check the reader role first. Read-only: entries are append-only (20260010+).
import type { SupabaseClient } from '@supabase/supabase-js'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, 'public', any>
export interface AuditFilters { actor?: string; action?: string; from?: string; to?: string; page?: number }
export const AUDIT_PAGE_SIZE = 50
const DAY = /^\d{4}-\d{2}-\d{2}$/

export function cleanAuditFilters(sp: Record<string, string | undefined>): AuditFilters {
  const page = Math.max(1, Math.min(1000, Number(sp.page) || 1))
  return {
    actor: sp.actor && /^[0-9a-f-]{36}$/i.test(sp.actor) ? sp.actor : undefined,
    action: sp.action ? sp.action.replace(/[^a-z0-9_.]/gi, '').slice(0, 60) || undefined : undefined,
    from: sp.from && DAY.test(sp.from) ? sp.from : undefined,
    to: sp.to && DAY.test(sp.to) ? sp.to : undefined,
    page,
  }
}

export async function readAuditLog(db: Db, f: AuditFilters, opts: { limit?: number } = {}) {
  const limit = opts.limit ?? AUDIT_PAGE_SIZE
  const start = ((f.page ?? 1) - 1) * limit
  let q = db.from('platform_audit_logs')
    .select('id, created_at, actor_user_id, actor_role, action, target_entity_type, target_entity_id, metadata', { count: 'exact' })
    .order('created_at', { ascending: false })
  if (f.actor) q = q.eq('actor_user_id', f.actor)
  if (f.action) q = q.ilike('action', `${f.action}%`)
  // Dates are India time (the console's time zone).
  if (f.from) q = q.gte('created_at', `${f.from}T00:00:00+05:30`)
  if (f.to) q = q.lte('created_at', `${f.to}T23:59:59.999+05:30`)
  const { data, count } = await q.range(start, start + limit - 1)
  const rows = (data ?? []) as { id: string; created_at: string; actor_user_id: string; actor_role: string; action: string; target_entity_type: string; target_entity_id: string | null; metadata: Record<string, unknown> | null }[]
  const actorIds = [...new Set(rows.map((r) => r.actor_user_id).filter(Boolean))]
  const { data: profiles } = actorIds.length ? await db.from('profiles').select('auth_user_id, full_name').in('auth_user_id', actorIds) : { data: [] }
  const names = new Map(((profiles ?? []) as { auth_user_id: string; full_name: string }[]).map((p) => [p.auth_user_id, p.full_name]))
  return { rows: rows.map((r) => ({ ...r, actorName: names.get(r.actor_user_id) ?? 'Unknown' })), total: count ?? rows.length }
}

/** Metadata as readable "key: value" pairs (nested values shortened). */
export function auditDetails(meta: Record<string, unknown> | null): [string, string][] {
  if (!meta) return []
  return Object.entries(meta).map(([k, v]) => [k.replace(/_/g, ' '), typeof v === 'object' && v !== null ? JSON.stringify(v).slice(0, 160) : String(v)])
}

export function auditCsv(rows: Awaited<ReturnType<typeof readAuditLog>>['rows']): string {
  const cell = (v: unknown) => { const s = String(v ?? ''); return /^[=+\-@]/.test(s) ? `"'${s.replace(/"/g, '""')}"` : `"${s.replace(/"/g, '""')}"` }
  const head = ['When (UTC)', 'Who', 'Role', 'Action', 'Target type', 'Target id', 'Details']
  return [head.map(cell).join(','), ...rows.map((r) => [r.created_at, r.actorName, r.actor_role, r.action, r.target_entity_type, r.target_entity_id, auditDetails(r.metadata).map(([k, v]) => `${k}: ${v}`).join('; ')].map(cell).join(','))].join('\n')
}
