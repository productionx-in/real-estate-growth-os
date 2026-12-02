// lib/dal/milestones.ts — booking payment schedules (20260117). Server only; callers authorise the lead first.
import type { SupabaseClient } from '@supabase/supabase-js'
import { planProblem, scheduleAmounts, type PlanStep } from '@/lib/sales/milestones'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, 'public', any>

export interface Milestone { id: string; seq: number; name: string; stage: string; pct: number; amount: number; dueDate: string | null; status: 'pending' | 'demanded' | 'paid'; demandedAt: string | null; paidAt: string | null; paidAmount: number | null; receiptNo: string | null }
export interface BookingSchedule { bookingId: string; bookingNumber: string; unitNumber: string; projectName: string; total: number; tokenReceived: number; milestones: Milestone[] }

export async function leadSchedules(db: Db, orgId: string, leadId: string): Promise<BookingSchedule[]> {
  const { data: bookings } = await db.from('bookings')
    .select('id, booking_number, total_amount, booking_amount_received, status, unit:inventory_items(unit_number), project:projects(name)')
    .eq('org_id', orgId).eq('lead_id', leadId).neq('status', 'cancelled').order('created_at')
  const list = (bookings ?? []) as unknown as { id: string; booking_number: string; total_amount: number; booking_amount_received: number; unit: { unit_number: string } | null; project: { name: string } | null }[]
  if (!list.length) return []
  const { data: rows } = await db.from('booking_milestones').select('*').eq('org_id', orgId).in('booking_id', list.map((b) => b.id)).order('seq')
  return list.map((b) => ({
    bookingId: b.id, bookingNumber: b.booking_number, unitNumber: b.unit?.unit_number ?? '', projectName: b.project?.name ?? '',
    total: Number(b.total_amount), tokenReceived: Number(b.booking_amount_received ?? 0),
    milestones: ((rows ?? []) as Record<string, unknown>[]).filter((r) => r.booking_id === b.id).map((r) => ({
      id: r.id as string, seq: r.seq as number, name: r.name as string, stage: r.stage as string, pct: Number(r.pct), amount: Number(r.amount),
      dueDate: (r.due_date as string | null) ?? null, status: r.status as Milestone['status'], demandedAt: (r.demanded_at as string | null) ?? null,
      paidAt: (r.paid_at as string | null) ?? null, paidAmount: r.paid_amount == null ? null : Number(r.paid_amount), receiptNo: (r.receipt_no as string | null) ?? null,
    })),
  }))
}

/** Create a booking's schedule (only when it has none). The booking must belong to this lead and workspace. The token
 *  already received marks the first milestone paid when it covers it. */
export async function createSchedule(db: Db, i: { orgId: string; leadId: string; bookingId: string; steps: (PlanStep & { dueDate?: string | null })[]; actorId: string }) {
  const problem = planProblem(i.steps)
  if (problem) return { error: problem }
  const { data: b } = await db.from('bookings').select('id, total_amount, booking_amount_received').eq('id', i.bookingId).eq('org_id', i.orgId).eq('lead_id', i.leadId).maybeSingle()
  if (!b) return { error: 'Booking not found.' }
  const { count } = await db.from('booking_milestones').select('id', { count: 'exact', head: true }).eq('booking_id', b.id)
  if ((count ?? 0) > 0) return { error: 'This booking already has a payment schedule.' }
  const total = Number(b.total_amount), token = Number(b.booking_amount_received ?? 0)
  const amounts = scheduleAmounts(total, i.steps)
  const now = new Date().toISOString()
  const rows = i.steps.map((s, n) => {
    const paidByToken = n === 0 && token > 0 && token >= amounts[0]
    return {
      org_id: i.orgId, booking_id: b.id, seq: n + 1, name: s.name.trim().slice(0, 60), stage: s.stage, pct: s.pct, amount: amounts[n],
      due_date: s.dueDate || null, status: paidByToken ? 'paid' : 'pending', paid_at: paidByToken ? now : null, paid_amount: paidByToken ? token : null,
      receipt_no: paidByToken ? 'Booking token' : null, updated_by: i.actorId,
    }
  })
  const { error } = await db.from('booking_milestones').insert(rows)
  return error ? { error: 'The schedule could not be saved.' } : { ok: true as const }
}

/** Demand or record payment for a milestone of a booking that belongs to this lead. */
export async function updateMilestone(db: Db, i: { orgId: string; leadId: string; milestoneId: string; actorId: string; action: 'demand' | 'paid' | 'undo'; amount?: number; receiptNo?: string | null; dueDate?: string | null }) {
  const { data: m } = await db.from('booking_milestones').select('id, booking_id, status, amount, name').eq('id', i.milestoneId).eq('org_id', i.orgId).maybeSingle()
  if (!m) return { error: 'Milestone not found.' }
  const { data: b } = await db.from('bookings').select('id').eq('id', m.booking_id).eq('org_id', i.orgId).eq('lead_id', i.leadId).maybeSingle()
  if (!b) return { error: 'Milestone not found.' }
  const now = new Date().toISOString()
  const patch: Record<string, unknown> = { updated_by: i.actorId }
  if (i.action === 'demand') {
    if (m.status === 'paid') return { error: 'Already paid.' }
    Object.assign(patch, { status: 'demanded', demanded_at: now, ...(i.dueDate ? { due_date: i.dueDate } : {}) })
  } else if (i.action === 'paid') {
    Object.assign(patch, { status: 'paid', paid_at: now, paid_amount: i.amount ?? Number(m.amount), receipt_no: i.receiptNo?.trim().slice(0, 40) || null })
  } else {
    Object.assign(patch, { status: 'pending', paid_at: null, paid_amount: null, receipt_no: null, demanded_at: null })
  }
  const { error } = await db.from('booking_milestones').update(patch).eq('id', m.id)
  if (error) return { error: 'Could not save.' }
  const note = i.action === 'demand' ? `Payment demand sent: ${m.name}` : i.action === 'paid' ? `Payment received: ${m.name} — ₹${Math.round(i.amount ?? Number(m.amount)).toLocaleString('en-IN')}${i.receiptNo ? ` (receipt ${i.receiptNo})` : ''}` : `Payment record undone: ${m.name}`
  await db.from('lead_activities').insert({ lead_id: i.leadId, actor_id: i.actorId, type: 'note_added', note, metadata: { event: `milestone_${i.action}`, milestone_id: m.id } })
  return { ok: true as const }
}
