// lib/jobs/cron-fallback.ts — Vercel Cron as a second scheduler for the jobs people notice when they stop: the 08:01 IST
// morning report and the 21:01 IST executive brief. pg_cron (migration 20260136) stays the primary; both queue the
// same job with the same dedupe key (enqueue_job ignores the second), so they never send twice.
export const CRON_TASKS = {
  'morning-report': { kind: 'email.daily_reports', key: (d: string) => `email.daily_reports:${d}` },
  'executive-brief': { kind: 'brief.executive', key: (d: string) => `brief.executive:${d}` },
} as const
export type CronTask = keyof typeof CRON_TASKS

/** YYYYMMDD in India time — the same day the SQL schedules use (to_char(now() AT TIME ZONE 'Asia/Kolkata', …)). */
export function istDayKey(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).replace(/-/g, '')
}

export function isCronTask(t: string): t is CronTask {
  return Object.prototype.hasOwnProperty.call(CRON_TASKS, t)
}
