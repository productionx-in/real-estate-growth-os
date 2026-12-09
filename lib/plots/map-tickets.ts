// lib/plots/map-tickets.ts — help with a LIVE plot map (migration 20260137, plot_map_support_tickets; server only).
// The workspace (owners, admins, managers) asks the RE team (Production X), without taking the map down:
//   issue_report — a plot is placed or numbered wrong (high priority; staff fix it on a new draft, the live map stays);
//   map_update   — a new drawing / revision to apply;
//   removal      — take the map down (staff archive it, reversibly).
// One open ticket per kind per map. Staff see the workspace's words and the map's name — never units, prices or buyers.
import type { SupabaseClient } from '@supabase/supabase-js'

type Db = SupabaseClient

export const TICKET_KINDS = ['issue_report', 'map_update', 'removal'] as const
export type TicketKind = (typeof TICKET_KINDS)[number]
export const TICKET_STATUSES = ['open', 'in_progress', 'resolved', 'declined'] as const
export type TicketStatus = (typeof TICKET_STATUSES)[number]
export const TICKET_OPEN: readonly TicketStatus[] = ['open', 'in_progress']
export const TICKET_LABEL: Record<TicketKind, string> = {
  issue_report: 'Plot placement issue', map_update: 'Map update', removal: 'Remove the map',
}
export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Sent to the RE team', in_progress: 'Being worked on', resolved: 'Done', declined: 'Closed',
}
/** Who raises tickets: the same people who manage the map. */
export const TICKET_ROLES = ['owner', 'admin', 'manager'] as const

export interface MapTicket {
  id: string; org_id: string; project_id: string; layout_id: string; kind: TicketKind; priority: 'normal' | 'high'
  message: string; status: TicketStatus; staff_reply: string | null; raised_by: string | null; handled_by: string | null
  created_at: string; updated_at: string; closed_at: string | null
  /** The fix draft being prepared for this ticket (20260138). */
  version_id?: string | null
}
const COLUMNS = 'id, org_id, project_id, layout_id, kind, priority, message, status, staff_reply, raised_by, handled_by, created_at, updated_at, closed_at, version_id'

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

async function audit(db: Db, row: { org_id: string; actor_kind: 'member' | 'platform'; actor_profile_id?: string | null; actor_label?: string | null; action: string; target_id: string; metadata: Record<string, unknown> }) {
  await db.from('org_audit_logs').insert({ target_type: 'plot_map_support_ticket', ...row }).then(() => undefined, () => undefined)
}

/** The workspace asks for help with one of its live maps. */
export async function raiseMapTicket(db: Db, a: { orgId: string; projectId: string; layoutId: string; profileId: string; kind: TicketKind; message: string }):
  Promise<{ ok: true; id: string } | Fail> {
  const message = a.message.replace(/\s+\n/g, '\n').trim().slice(0, 1000)
  if (message.length < 3) return fail(400, 'Tell the RE team what to change.')
  const { data: layout } = await db.from('plot_layouts').select('id, status').eq('org_id', a.orgId).eq('project_id', a.projectId).eq('id', a.layoutId).maybeSingle()
  if (!layout) return fail(404, 'Map not found.')
  if (layout.status !== 'published' && !(layout.status === 'paused' && a.kind !== 'issue_report')) return fail(409, 'This map is not live yet. Use the set-up request instead.')
  const { data, error } = await db.from('plot_map_support_tickets').insert({
    org_id: a.orgId, project_id: a.projectId, layout_id: a.layoutId, kind: a.kind, priority: a.kind === 'issue_report' ? 'high' : 'normal',
    message, raised_by: a.profileId,
  }).select('id').single()
  if (error || !data) {
    if (/uq_plot_map_support_tickets_open|duplicate key/i.test(error?.message ?? '')) return fail(409, 'You already have an open request of this kind for this map. The RE team will reply to it first.')
    return fail(500, 'The request could not be sent. Please try again.')
  }
  await audit(db, { org_id: a.orgId, actor_kind: 'member', actor_profile_id: a.profileId, action: `plot_map.ticket_${a.kind}`, target_id: data.id, metadata: { project_id: a.projectId, layout_id: a.layoutId } })
  return { ok: true, id: data.id }
}

/** The project's tickets, newest first (open ones and the last few closed). */
export async function projectMapTickets(db: Db, orgId: string, projectId: string, limit = 10): Promise<MapTicket[]> {
  const { data } = await db.from('plot_map_support_tickets').select(COLUMNS).eq('org_id', orgId).eq('project_id', projectId).order('created_at', { ascending: false }).limit(limit)
  return (data ?? []) as MapTicket[]
}

export async function countOpenMapTickets(db: unknown): Promise<number> {
  const { count } = await (db as Db).from('plot_map_support_tickets').select('id', { count: 'exact', head: true }).eq('status', 'open')
  return count ?? 0
}

/** Console queue: open first, high priority first, oldest first; with workspace, project and map names. */
export async function staffTicketQueue(db: Db, statuses: readonly TicketStatus[]) {
  const { data } = await db.from('plot_map_support_tickets').select(COLUMNS).in('status', [...statuses]).order('created_at', { ascending: true }).limit(200)
  const rows = (data ?? []) as MapTicket[]
  const ids = (k: 'org_id' | 'project_id' | 'layout_id') => [...new Set(rows.map((r) => r[k]))]
  const [{ data: orgs }, { data: projects }, { data: layouts }] = await Promise.all([
    ids('org_id').length ? db.from('organisations').select('id, name').in('id', ids('org_id')) : Promise.resolve({ data: [] }),
    ids('project_id').length ? db.from('projects').select('id, name').in('id', ids('project_id')) : Promise.resolve({ data: [] }),
    ids('layout_id').length ? db.from('plot_layouts').select('id, name, status').in('id', ids('layout_id')) : Promise.resolve({ data: [] }),
  ])
  const name = (list: unknown) => new Map(((list ?? []) as { id: string; name: string }[]).map((o) => [o.id, o.name]))
  const on = name(orgs), pn = name(projects), ln = name(layouts)
  const ls = new Map(((layouts ?? []) as { id: string; status: string }[]).map((l) => [l.id, l.status]))
  return rows
    .map((r) => ({ ...r, orgName: on.get(r.org_id) ?? 'Workspace', projectName: pn.get(r.project_id) ?? 'Project', layoutName: ln.get(r.layout_id) ?? 'Map', layoutStatus: ls.get(r.layout_id) ?? 'published' }))
    .sort((a, b) => Number(TICKET_OPEN.includes(b.status)) - Number(TICKET_OPEN.includes(a.status)) || (a.priority === b.priority ? 0 : a.priority === 'high' ? -1 : 1) || a.created_at.localeCompare(b.created_at))
}

/** Staff: start working on a ticket, or close it as done / declined with a reply the workspace sees. */
export async function staffTicketAction(db: Db, a: { id: string; staffUserId: string; staffLabel: string; action: 'start' | 'resolve' | 'decline'; reply: string | null }):
  Promise<{ ok: true; orgId: string } | Fail> {
  const { data } = await db.from('plot_map_support_tickets').select(COLUMNS).eq('id', a.id).maybeSingle()
  const t = data as MapTicket | null
  if (!t) return fail(404, 'Ticket not found.')
  if (!TICKET_OPEN.includes(t.status)) return fail(409, 'This ticket is closed.')
  const reply = a.reply?.trim().slice(0, 1000) || null
  if (a.action === 'decline' && !reply) return fail(400, 'Say why, so the workspace knows what to do next.')
  const now = new Date().toISOString()
  const values = a.action === 'start'
    ? { status: 'in_progress', handled_by: a.staffUserId, ...(reply ? { staff_reply: reply } : {}) }
    : { status: a.action === 'resolve' ? 'resolved' : 'declined', handled_by: a.staffUserId, staff_reply: reply, closed_at: now }
  if (a.action === 'start' && t.status !== 'open') return fail(409, 'Already being worked on.')
  const { error } = await db.from('plot_map_support_tickets').update(values).eq('id', t.id).eq('status', t.status)
  if (error) return fail(409, 'The ticket changed meanwhile — reload the page.')
  await audit(db, { org_id: t.org_id, actor_kind: 'platform', actor_label: a.staffLabel, action: `plot_map.ticket_${a.action}`, target_id: t.id, metadata: { kind: t.kind, layout_id: t.layout_id } })
  if (a.action !== 'start') {
    const { data: members } = await db.from('org_members').select('profile_id').eq('org_id', t.org_id).eq('status', 'active').in('role', ['owner', 'admin'])
    const rows = ((members ?? []) as { profile_id: string }[]).map((m) => ({
      org_id: t.org_id, recipient_profile_id: m.profile_id, type: 'plot_map',
      title: a.action === 'resolve' ? `RE team: ${TICKET_LABEL[t.kind].toLowerCase()} done` : `The RE team replied about your ${TICKET_LABEL[t.kind].toLowerCase()}`,
      body: (reply ?? 'Open the project’s plot map for details.').slice(0, 500), data: { project_id: t.project_id }, dedupe_key: `plot_map:ticket:${t.id}:${a.action}`,
    }))
    if (rows.length) await db.from('notifications').upsert(rows, { onConflict: 'recipient_profile_id,dedupe_key', ignoreDuplicates: true }).then(() => undefined, () => undefined)
  }
  return { ok: true, orgId: t.org_id }
}
