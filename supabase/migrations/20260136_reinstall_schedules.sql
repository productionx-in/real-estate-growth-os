-- 20260136_reinstall_schedules.sql — one place that (re)creates every pg_cron schedule.
--
-- The Mumbai production database (moved 5 Dec 2026) has pg_cron and pg_net available but not installed, and no
-- Vault secrets for the job worker, so every schedule from earlier migrations was skipped: no 08:01 IST morning report,
-- no job worker, no e-mail outbox sweep, no hold releases. Once the extensions are enabled (Dashboard → Database →
-- Extensions) run `SELECT public.regrow_install_schedules();` — or re-apply this migration — and every job is back.
-- Idempotent: each schedule is dropped by name and created again. Without pg_cron it does nothing and says so.
-- Same schedules and dedupe keys as the migrations that introduced them (20260039 … 20260116).
BEGIN;

CREATE OR REPLACE FUNCTION public.regrow_install_schedules()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $fn$
DECLARE
  s RECORD; n INTEGER := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE NOTICE 'regrow_install_schedules: pg_cron is not installed; nothing scheduled';
    RETURN 0;
  END IF;
  FOR s IN SELECT * FROM (VALUES
    ('regrow-job-worker',            '* * * * *',    'SELECT public.regrow_invoke_job_worker()'),
    ('regrow-lead-responses',        '* * * * *',    'SELECT public.process_lead_responses()'),
    ('regrow-billing-periods',       '*/15 * * * *', 'SELECT public.billing_enforce_periods()'),
    ('regrow-payments-poll',         '*/10 * * * *', $q$SELECT public.enqueue_job('payments.poll_pending', '{}'::jsonb, NULL, now(), 'payments.poll_pending:' || to_char(now(), 'YYYYMMDDHH24MI'))$q$),
    ('regrow-payments-health',       '*/5 * * * *',  $q$SELECT public.enqueue_job('payments.health_check', '{}'::jsonb, NULL, now(), 'payments.health_check:' || to_char(now(), 'YYYYMMDDHH24MI'))$q$),
    ('regrow-payments-reconcile',    '30 21 * * *',  $q$SELECT public.enqueue_job('payments.reconcile', '{}'::jsonb, NULL, now(), 'payments.reconcile:' || to_char(now(), 'YYYYMMDD'))$q$),
    ('regrow-payments-mandates',     '7 * * * *',    $q$SELECT public.enqueue_job('payments.mandate_cycle', '{}'::jsonb, NULL, now(), 'payments.mandate_cycle:' || to_char(now(), 'YYYYMMDDHH24'))$q$),
    ('regrow-customer-emails',       '13 * * * *',   $q$SELECT public.enqueue_job('email.customer_lifecycle', '{}'::jsonb, NULL, now(), 'email.customer_lifecycle:' || to_char(now(), 'YYYYMMDDHH24'))$q$),
    ('regrow-daily-reports',         '31 2 * * *',   $q$SELECT public.enqueue_job('email.daily_reports', '{}'::jsonb, NULL, now(), 'email.daily_reports:' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD'))$q$),
    ('regrow-email-outbox',          '*/5 * * * *',  'SELECT public.email_outbox_sweep()'),
    ('regrow-purge-archived-leads',  '17 3 * * *',   'SELECT public.purge_archived_leads()'),
    ('regrow-release-expired-holds', '*/10 * * * *', 'SELECT public.release_expired_holds()'),
    ('regrow-weekly-digest',         '43 2 * * 1',   $q$SELECT public.enqueue_job('email.weekly_digest', '{}'::jsonb, NULL, now(), 'email.weekly_digest:' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'IYYY-IW'))$q$),
    ('regrow-sign-in-purge',         '40 20 * * *',  'SELECT public.purge_old_sign_in_events()'),
    ('regrow-award-trophies',        '35 19 * * *',  'SELECT public.award_due_trophies()'),
    ('regrow-reward-sweep',          '7 * * * *',    'SELECT public.reward_sweep()'),
    ('repx-site-pageviews-purge',    '17 21 * * *',  'SELECT public.purge_site_pageviews()'),
    ('regrow-warn-expiring-holds',   '*/10 * * * *', 'SELECT public.warn_expiring_holds()'),
    ('regrow-executive-brief',       '31 15 * * *',  $q$SELECT public.enqueue_job('brief.executive', '{}'::jsonb, NULL, now(), 'brief.executive:' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD'))$q$)
  ) AS t(name, cron, command)
  LOOP
    EXECUTE 'SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = $1' USING s.name;
    EXECUTE 'SELECT cron.schedule($1, $2, $3)' USING s.name, s.cron, s.command;
    n := n + 1;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE NOTICE 'regrow_install_schedules: pg_net is not installed; the job worker cannot be called until it is';
  END IF;
  RETURN n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.regrow_install_schedules() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.regrow_install_schedules() TO service_role;

-- Claim one job by id, so a cron call runs the job it just queued even behind a backlog of older due jobs
-- (claim_jobs takes the oldest first). Same locking rules as claim_jobs; returns nothing if already taken/done.
CREATE OR REPLACE FUNCTION public.claim_job(p_job_id UUID, p_lock_seconds INTEGER DEFAULT 120)
RETURNS SETOF public.scheduled_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.scheduled_jobs j
  SET status = 'running',
      attempts = j.attempts + 1,
      locked_until = now() + make_interval(secs => greatest(p_lock_seconds, 10)),
      updated_at = now()
  WHERE j.id IN (
    SELECT s.id FROM public.scheduled_jobs s
    WHERE s.id = p_job_id AND s.run_at <= now()
      AND (s.status = 'pending' OR (s.status = 'running' AND s.locked_until < now()))
    FOR UPDATE SKIP LOCKED
  )
  RETURNING j.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_job(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_job(UUID, INTEGER) TO service_role;

SELECT public.regrow_install_schedules();

COMMIT;
