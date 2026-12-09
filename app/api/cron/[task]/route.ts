// app/api/cron/[task]/route.ts — called by Vercel Cron (vercel.json) with `Authorization: Bearer <CRON_SECRET>`.
// Queues the task's job (same dedupe key as pg_cron, so never twice a day) and runs what is due, so the morning
// report goes out even while pg_cron / the job worker are not set up. Fails closed without CRON_SECRET.
import { NextResponse, type NextRequest } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { createServiceClient } from '@/lib/supabase/server'
import { runDueJobs } from '@/lib/jobs/runner'
import { CRON_TASKS, isCronTask, istDayKey } from '@/lib/jobs/cron-fallback'
import '@/lib/notifications/register'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

function authorised(header: string | null, secret: string): boolean {
  if (!header?.startsWith('Bearer ')) return false
  const a = Buffer.from(header.slice(7)), b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ task: string }> }) {
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 16) return NextResponse.json({ error: 'Cron is not configured' }, { status: 503 })
  if (!authorised(request.headers.get('authorization'), secret)) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 })
  const { task } = await params
  if (!isCronTask(task)) return NextResponse.json({ error: 'Unknown task' }, { status: 404 })

  const db = createServiceClient()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rpc = db as unknown as { rpc: (f: string, a: Record<string, unknown>) => any }
  const t = CRON_TASKS[task]
  const { data: id, error } = await rpc.rpc('enqueue_job', { p_kind: t.kind, p_payload: {}, p_org_id: null, p_run_at: new Date().toISOString(), p_dedupe_key: t.key(istDayKey()) })
  if (error) {
    console.error('[cron] enqueue failed', task, error.message)
    return NextResponse.json({ error: 'Could not queue the job' }, { status: 500 })
  }
  // Then run what else is due (anything the missing worker left behind), a few batches within the time limit.
  const total = { claimed: 0, done: 0, retried: 0, dead: 0 }
  const started = Date.now()
  try {
    // The task's own job first, so a backlog of older due jobs cannot push it past the time limit.
    if (typeof id === 'string') {
      const s = await runDueJobs(db, { jobId: id })
      total.claimed += s.claimed; total.done += s.done; total.retried += s.retried; total.dead += s.dead
    }
    for (let i = 0; i < 10 && Date.now() - started < 240_000; i++) {
      const s = await runDueJobs(db)
      total.claimed += s.claimed; total.done += s.done; total.retried += s.retried; total.dead += s.dead
      if (s.claimed === 0) break
    }
  } catch (err) {
    console.error('[cron] run failed', task, err instanceof Error ? err.message : err)
    return NextResponse.json({ queued: !!id, error: 'Run failed', ...total }, { status: 500 })
  }
  return NextResponse.json({ task, queued: !!id, ...total })
}
