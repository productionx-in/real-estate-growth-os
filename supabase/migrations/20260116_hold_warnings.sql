-- 20260116_hold_warnings.sql
-- Auto-expiring holds, part 2 (part 1: 20260074 releases a hold when it runs out). Two hours before a hold ends, the
-- person who placed it gets an alert ("Hold on N12 ends at 6:30 pm — book it or let it go"), once per hold. The
-- inventory screens show the live countdown from inventory_items.held_until.

BEGIN;

ALTER TABLE public.inventory_items ADD COLUMN IF NOT EXISTS hold_warned_at TIMESTAMPTZ;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (
  'lead_assigned', 'lead_unassigned', 'sla_nudge', 'sla_breach', 'follow_up_due', 'follow_up_overdue', 'document_viewed', 'plot_map',
  'lead_new', 'lead_uncontacted', 'achievement', 'account', 'support', 'team', 'hold_expiring', 'daily_brief'));

-- Every 10 minutes: holds ending within two hours that were not warned about yet (a later hold on the same unit is
-- warned again: the earlier warning predates it).
CREATE OR REPLACE FUNCTION public.warn_expiring_holds()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r RECORD; v_by UUID; n INTEGER := 0;
BEGIN
  FOR r IN SELECT i.id, i.org_id, i.unit_number, i.held_until FROM public.inventory_items i
            WHERE i.status = 'on_hold' AND i.held_until IS NOT NULL
              AND i.held_until > now() AND i.held_until <= now() + interval '2 hours'
              AND (i.hold_warned_at IS NULL OR i.hold_warned_at < i.held_until - interval '1 day')
            ORDER BY i.held_until LIMIT 500 FOR UPDATE SKIP LOCKED
  LOOP
    SELECT h.changed_by INTO v_by FROM public.inventory_status_history h
     WHERE h.inventory_id = r.id AND h.new_status = 'on_hold' ORDER BY h.created_at DESC LIMIT 1;
    UPDATE public.inventory_items SET hold_warned_at = now() WHERE id = r.id;
    IF v_by IS NOT NULL THEN
      PERFORM public.regrow_notify(r.org_id, v_by, 'hold_expiring',
        'Hold on ' || r.unit_number || ' ends at ' || to_char(r.held_until AT TIME ZONE 'Asia/Kolkata', 'HH12:MI am'),
        'Book it, or it goes back to Available automatically.', NULL, 'holdwarn:' || r.id || ':' || extract(epoch FROM r.held_until)::bigint);
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.warn_expiring_holds() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.warn_expiring_holds() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'regrow-warn-expiring-holds';
    PERFORM cron.schedule('regrow-warn-expiring-holds', '*/10 * * * *', 'SELECT public.warn_expiring_holds()');
  END IF;
END $$;

COMMIT;

-- The 9 PM executive brief (lib/jobs/executive-brief.ts): a notification (bell + phone push) and an e-mail to each
-- workspace owner, once a day.
BEGIN;
ALTER TABLE public.customer_email_log DROP CONSTRAINT IF EXISTS customer_email_log_kind_check;
ALTER TABLE public.customer_email_log ADD CONSTRAINT customer_email_log_kind_check
  CHECK (kind IN ('welcome', 'trial_ending', 'trial_ended', 'invoice_issued', 'payment_received', 'payment_failed', 'workspace_state',
                  'plan_active', 'member_joined', 'daily_member', 'daily_manager', 'weekly_manager',
                  'plot_map_activated', 'plot_map_action_needed', 'plot_map_published', 'plot_map_delayed',
                  'trial_extended', 'support_reply', 'support_update', 'member_added', 'modules_changed', 'support_staff',
                  'executive_brief'));
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'regrow-executive-brief';
    -- 21:01 IST = 15:31 UTC.
    PERFORM cron.schedule('regrow-executive-brief', '31 15 * * *',
      $q$SELECT public.enqueue_job('brief.executive', '{}'::jsonb, NULL, now(), 'brief.executive:' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD'))$q$);
  END IF;
END $$;
COMMIT;
