-- 20260147_rio_moments.sql
-- Rio Moments (the in-app companion's welcome and daily greeting):
--   * rio_moment_deliveries — one row per person, workspace, moment and period: what Rio showed, when it was dismissed or
--     acted on. The unique key is the idempotency: two tabs, two devices or a retry cannot show the same moment twice.
--     A row with moment_key '*' means "no greetings for me" (a personal mute).
--     Server-only: RLS on, no client privileges; the API reads and writes it for the signed-in person only.
--   * org_settings.rio — the workspace switches {moments, daily} for owners and admins. Absent means on.
-- Additive only.

BEGIN;

CREATE TABLE IF NOT EXISTS public.rio_moment_deliveries (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  profile_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  moment_key   TEXT NOT NULL CHECK (moment_key ~ '^([a-z_]{1,40}|\*)$'),
  period_key   TEXT NOT NULL CHECK (char_length(period_key) BETWEEN 1 AND 20),
  shown_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  dismissed_at TIMESTAMPTZ,
  acted_at     TIMESTAMPTZ,
  UNIQUE (org_id, profile_id, moment_key, period_key)
);
CREATE INDEX IF NOT EXISTS idx_rio_moments_person ON public.rio_moment_deliveries (org_id, profile_id, shown_at DESC);

-- A delivery belongs to a member of that workspace, and its identity never changes.
CREATE OR REPLACE FUNCTION public.guard_rio_moment_delivery()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.org_id = NEW.org_id AND m.profile_id = NEW.profile_id) THEN
      RAISE EXCEPTION 'rio moment: the person is not a member of this workspace' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.profile_id IS DISTINCT FROM OLD.profile_id
     OR NEW.moment_key IS DISTINCT FROM OLD.moment_key OR NEW.period_key IS DISTINCT FROM OLD.period_key THEN
    RAISE EXCEPTION 'rio moment: the identity of a delivery cannot change' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_rio_moment_delivery ON public.rio_moment_deliveries;
CREATE TRIGGER trg_guard_rio_moment_delivery BEFORE INSERT OR UPDATE ON public.rio_moment_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.guard_rio_moment_delivery();

ALTER TABLE public.rio_moment_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rio_moment_deliveries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rio_moment_deliveries TO service_role;

ALTER TABLE public.org_settings
  ADD COLUMN IF NOT EXISTS rio JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(rio) = 'object' AND pg_column_size(rio) < 2048);

COMMIT;
