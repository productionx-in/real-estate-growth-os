-- 20260113_account_notifications.sql — in-app notifications and e-mails for account events that had neither:
-- the RE team extending a trial or switching a module, support replies and case updates, and a teammate joining.
--   notifications.type gains 'account', 'support' and 'team' (shown as banners with a sound, and sent as push).
--   customer_email_log.kind gains the matching e-mails (each sent once, by its dedupe key).
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (
  'lead_assigned', 'lead_unassigned', 'sla_nudge', 'sla_breach', 'follow_up_due', 'follow_up_overdue', 'document_viewed', 'plot_map',
  'lead_new', 'lead_uncontacted', 'achievement', 'account', 'support', 'team'));

ALTER TABLE public.customer_email_log DROP CONSTRAINT IF EXISTS customer_email_log_kind_check;
ALTER TABLE public.customer_email_log ADD CONSTRAINT customer_email_log_kind_check
  CHECK (kind IN ('welcome', 'trial_ending', 'trial_ended', 'invoice_issued', 'payment_received', 'payment_failed', 'workspace_state',
                  'plan_active', 'member_joined', 'daily_member', 'daily_manager', 'weekly_manager',
                  'plot_map_activated', 'plot_map_action_needed', 'plot_map_published', 'plot_map_delayed',
                  'trial_extended', 'support_reply', 'support_update', 'member_added', 'modules_changed', 'support_staff'));
