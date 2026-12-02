// lib/sales/milestones.ts — payment schedules for booked units: the standard construction-linked plan, amounts from
// percentages (rounded so they always add up to the total), and the balance. Pure: shared by the API, the UI and tests.
export type Stage = 'booking' | 'agreement' | 'plinth' | 'slab' | 'brickwork' | 'finishing' | 'handover' | 'custom'
export interface PlanStep { name: string; stage: Stage; pct: number }

export const STANDARD_PLAN: PlanStep[] = [
  { name: 'Booking', stage: 'booking', pct: 10 },
  { name: 'Agreement', stage: 'agreement', pct: 10 },
  { name: 'Plinth', stage: 'plinth', pct: 15 },
  { name: 'Slab', stage: 'slab', pct: 25 },
  { name: 'Brickwork', stage: 'brickwork', pct: 15 },
  { name: 'Finishing', stage: 'finishing', pct: 15 },
  { name: 'Handover', stage: 'handover', pct: 10 },
]

/** Amounts per step; the last step absorbs rounding so the schedule adds up to the total exactly. */
export function scheduleAmounts(total: number, steps: { pct: number }[]): number[] {
  const out = steps.map((s) => Math.round((total * s.pct) / 100))
  const diff = Math.round(total) - out.reduce((a, b) => a + b, 0)
  if (out.length) out[out.length - 1] += diff
  return out
}

export function planProblem(steps: PlanStep[]): string | null {
  if (!steps.length) return 'Add at least one milestone.'
  if (steps.length > 30) return 'At most 30 milestones.'
  if (steps.some((s) => !s.name.trim() || s.pct <= 0)) return 'Every milestone needs a name and a share above 0%.'
  const sum = Math.round(steps.reduce((a, s) => a + s.pct, 0) * 1000) / 1000
  return sum === 100 ? null : `The shares add up to ${sum}%, not 100%.`
}

export interface MilestoneRow { status: 'pending' | 'demanded' | 'paid'; amount: number; paid_amount: number | null }
export function balance(rows: MilestoneRow[], total: number) {
  const paid = rows.reduce((a, r) => a + (r.status === 'paid' ? Number(r.paid_amount ?? r.amount) : 0), 0)
  const demanded = rows.filter((r) => r.status === 'demanded').reduce((a, r) => a + Number(r.amount), 0)
  return { paid, demanded, balance: Math.max(0, Math.round(total - paid)), pctPaid: total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0 }
}
