-- 20260148_rio_moments_phase2.sql
-- Rio Moments phase 2 (live-data celebrations and nudges). Additive and idempotent:
--   * rio_moment_deliveries.moment_key and period_key take longer, digit-bearing keys, because a delivery is now one
--     achievement unlock (ach_<key>, period = the unlock window), one target milestone (prog_<metric>_<period>_<pct>,
--     period = the target window's first day) or one reminder (due_followups, visit_<id>). The unique key stays
--     (org_id, profile_id, moment_key, period_key), so a milestone shown once never replays on another tab or device.
--   * Two kinds of personal mute: '*' (every moment, phase 1) and '*n' (nudges and progress only).
-- Still server-only: RLS on, no client privileges. org_settings.rio gains optional celebrations / nudges switches
-- (read as "on" when absent), so no column change is needed.

BEGIN;

ALTER TABLE public.rio_moment_deliveries DROP CONSTRAINT IF EXISTS rio_moment_deliveries_moment_key_check;
ALTER TABLE public.rio_moment_deliveries ADD CONSTRAINT rio_moment_deliveries_moment_key_check
  CHECK (moment_key ~ '^([a-z0-9_]{1,80}|\*n?)$');
ALTER TABLE public.rio_moment_deliveries DROP CONSTRAINT IF EXISTS rio_moment_deliveries_period_key_check;
ALTER TABLE public.rio_moment_deliveries ADD CONSTRAINT rio_moment_deliveries_period_key_check
  CHECK (char_length(period_key) BETWEEN 1 AND 40);

COMMIT;
