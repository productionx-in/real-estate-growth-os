-- Phase B — geo-fenced site attendance, manager/admin approval and revert, payroll sync state.
--
--   * site_attendance_logs        — one row per site check-in. The server computes distance and geo_status; every log
--                                   starts 'pending'. Pending / rejected logs can never be queued or synced to payroll.
--   * site_attendance_audit_logs  — append-only trail of check-ins, approvals, rejections, reverts and sync changes.
--   * site_attendance_transition  — the only way approval_status changes (SECURITY DEFINER, row-locked, role-checked).
--   * site_attendance_mark_sync   — the only way payroll_sync_status changes.
--   * org_settings.payroll        — payroll export / webhook configuration (owner/admin only, via the app).
--
-- Server-only: RLS on, no client privileges. Every read and write goes through the service role after the app has
-- authorised the caller and scoped the query by organisation.

BEGIN;

-- The geofence radius is also added by 20260149; repeated here so this migration stands alone.
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS geofence_radius_m INT NOT NULL DEFAULT 300;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_geofence_radius_m_check') THEN
    ALTER TABLE public.projects ADD CONSTRAINT projects_geofence_radius_m_check CHECK (geofence_radius_m BETWEEN 25 AND 5000);
  END IF;
END $$;

ALTER TABLE public.org_settings
  ADD COLUMN IF NOT EXISTS payroll JSONB NOT NULL DEFAULT '{}'::jsonb
  CHECK (jsonb_typeof(payroll) = 'object' AND pg_column_size(payroll) < 4096);

-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.site_attendance_logs (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  profile_id            UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  project_id            UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  check_in_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  check_out_at          TIMESTAMPTZ,
  check_in_lat          DOUBLE PRECISION CHECK (check_in_lat BETWEEN -90 AND 90),
  check_in_lng          DOUBLE PRECISION CHECK (check_in_lng BETWEEN -180 AND 180),
  check_in_accuracy_m   INT CHECK (check_in_accuracy_m IS NULL OR check_in_accuracy_m BETWEEN 0 AND 100000),
  distance_from_site_m  INT CHECK (distance_from_site_m IS NULL OR distance_from_site_m >= 0),
  geo_status            TEXT NOT NULL CHECK (geo_status IN ('in_zone', 'out_of_zone', 'no_gps')),
  work_note             TEXT CHECK (work_note IS NULL OR char_length(work_note) <= 1000),
  approval_status       TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  reviewed_by           UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at           TIMESTAMPTZ,
  review_note           TEXT CHECK (review_note IS NULL OR char_length(review_note) <= 500),
  payroll_sync_status   TEXT NOT NULL DEFAULT 'not_synced'
                        CHECK (payroll_sync_status IN ('not_synced', 'queued', 'synced', 'reverted_needs_sync')),
  payroll_synced_at     TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT site_attendance_checkout_after_checkin CHECK (check_out_at IS NULL OR check_out_at >= check_in_at),
  CONSTRAINT site_attendance_gps_consistency CHECK (
    (geo_status = 'no_gps' AND check_in_lat IS NULL AND check_in_lng IS NULL AND distance_from_site_m IS NULL)
    OR (geo_status <> 'no_gps' AND check_in_lat IS NOT NULL AND check_in_lng IS NOT NULL)
  ),
  -- Pending or rejected attendance must never be queued or synced to payroll.
  CONSTRAINT site_attendance_sync_requires_approval CHECK (
    payroll_sync_status NOT IN ('queued', 'synced') OR approval_status = 'approved'
  )
);

CREATE INDEX IF NOT EXISTS idx_site_attendance_org_status ON public.site_attendance_logs (org_id, approval_status, check_in_at DESC);
CREATE INDEX IF NOT EXISTS idx_site_attendance_org_profile ON public.site_attendance_logs (org_id, profile_id, check_in_at DESC);
CREATE INDEX IF NOT EXISTS idx_site_attendance_org_project ON public.site_attendance_logs (org_id, project_id, check_in_at DESC);
-- One open check-in per person: check out before checking in somewhere else.
CREATE UNIQUE INDEX IF NOT EXISTS uq_site_attendance_one_open
  ON public.site_attendance_logs (org_id, profile_id) WHERE check_out_at IS NULL;

-- Guard: same-organisation references, immutable identity/geo columns, and approval / sync columns that only the
-- transition functions may move.
CREATE OR REPLACE FUNCTION public.guard_site_attendance_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.id = NEW.project_id AND p.org_id = NEW.org_id) THEN
      RAISE EXCEPTION 'site_attendance_logs: project belongs to another organisation' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.org_id = NEW.org_id AND m.profile_id = NEW.profile_id AND m.status = 'active') THEN
      RAISE EXCEPTION 'site_attendance_logs: person is not an active member of this organisation' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.approval_status <> 'pending' OR NEW.payroll_sync_status <> 'not_synced'
       OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL OR NEW.review_note IS NOT NULL OR NEW.payroll_synced_at IS NOT NULL THEN
      RAISE EXCEPTION 'site_attendance_logs: a check-in always starts pending and unsynced' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.profile_id IS DISTINCT FROM OLD.profile_id
     OR NEW.project_id IS DISTINCT FROM OLD.project_id OR NEW.check_in_at IS DISTINCT FROM OLD.check_in_at
     OR NEW.check_in_lat IS DISTINCT FROM OLD.check_in_lat OR NEW.check_in_lng IS DISTINCT FROM OLD.check_in_lng
     OR NEW.check_in_accuracy_m IS DISTINCT FROM OLD.check_in_accuracy_m
     OR NEW.distance_from_site_m IS DISTINCT FROM OLD.distance_from_site_m OR NEW.geo_status IS DISTINCT FROM OLD.geo_status THEN
    RAISE EXCEPTION 'site_attendance_logs: identity and location of a check-in cannot change' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.check_out_at IS NOT NULL AND NEW.check_out_at IS DISTINCT FROM OLD.check_out_at THEN
    RAISE EXCEPTION 'site_attendance_logs: already checked out' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.approval_status IS DISTINCT FROM OLD.approval_status OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
      OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at OR NEW.review_note IS DISTINCT FROM OLD.review_note
      OR NEW.payroll_sync_status IS DISTINCT FROM OLD.payroll_sync_status OR NEW.payroll_synced_at IS DISTINCT FROM OLD.payroll_synced_at)
     AND coalesce(current_setting('app.site_attendance_transition', true), '') <> '1' THEN
    RAISE EXCEPTION 'site_attendance_logs: approval and payroll state change only through site_attendance_transition / site_attendance_mark_sync'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_site_attendance_log ON public.site_attendance_logs;
CREATE TRIGGER trg_guard_site_attendance_log BEFORE INSERT OR UPDATE ON public.site_attendance_logs
  FOR EACH ROW EXECUTE FUNCTION public.guard_site_attendance_log();

-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.site_attendance_audit_logs (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  log_id            UUID NOT NULL REFERENCES public.site_attendance_logs(id) ON DELETE CASCADE,
  event             TEXT NOT NULL CHECK (event IN ('check_in', 'check_out', 'approved', 'rejected', 'reverted', 'sync_queued', 'sync_done', 'sync_reset')),
  actor_profile_id  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  from_status       TEXT CHECK (from_status IS NULL OR from_status IN ('pending', 'approved', 'rejected')),
  to_status         TEXT CHECK (to_status IS NULL OR to_status IN ('pending', 'approved', 'rejected')),
  from_sync_status  TEXT,
  to_sync_status    TEXT,
  reason            TEXT CHECK (reason IS NULL OR char_length(reason) <= 500),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_site_attendance_audit_log ON public.site_attendance_audit_logs (org_id, log_id, created_at);

-- Append-only; rows disappear only with their organisation / log (FK cascade runs at trigger depth > 1).
CREATE OR REPLACE FUNCTION public.prevent_site_attendance_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% rows are append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END;
$$;

DROP TRIGGER IF EXISTS trg_site_attendance_audit_immutable ON public.site_attendance_audit_logs;
CREATE TRIGGER trg_site_attendance_audit_immutable BEFORE UPDATE OR DELETE ON public.site_attendance_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_site_attendance_audit_mutation();

-- Every check-in and check-out leaves a trail row, written by the database so it cannot be skipped.
CREATE OR REPLACE FUNCTION public.audit_site_attendance_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.site_attendance_audit_logs (org_id, log_id, event, actor_profile_id, to_status, to_sync_status)
    VALUES (NEW.org_id, NEW.id, 'check_in', NEW.profile_id, NEW.approval_status, NEW.payroll_sync_status);
  ELSIF OLD.check_out_at IS NULL AND NEW.check_out_at IS NOT NULL THEN
    INSERT INTO public.site_attendance_audit_logs (org_id, log_id, event, actor_profile_id, from_status, to_status)
    VALUES (NEW.org_id, NEW.id, 'check_out', NEW.profile_id, NEW.approval_status, NEW.approval_status);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_site_attendance_log ON public.site_attendance_logs;
CREATE TRIGGER trg_audit_site_attendance_log AFTER INSERT OR UPDATE ON public.site_attendance_logs
  FOR EACH ROW EXECUTE FUNCTION public.audit_site_attendance_log();

-- ---------------------------------------------------------------------------------------------------------------
-- Approve / reject / revert. Rules:
--   pending  -> approved | rejected   owner, admin, manager (a manager cannot review their own record; reject needs a reason)
--   approved -> pending | rejected    owner, admin only, reason required (revert)
--   rejected -> pending | approved    owner, admin only, reason required (revert)
-- A record that was queued/synced to payroll and leaves 'approved' becomes 'reverted_needs_sync' and the caller gets
-- event = 'attendance.reverted' so it can emit the reversal. Re-approving a reverted record leaves it at
-- 'reverted_needs_sync' until an admin confirms payroll has been corrected (site_attendance_mark_sync -> 'not_synced'),
-- so payroll is never sent the same hours twice.
CREATE OR REPLACE FUNCTION public.site_attendance_transition(
  p_org UUID, p_log UUID, p_actor UUID, p_to TEXT, p_reason TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_role TEXT;
  v_row public.site_attendance_logs%ROWTYPE;
  v_reason TEXT := nullif(btrim(coalesce(p_reason, '')), '');
  v_is_revert BOOLEAN;
  v_new_sync TEXT;
  v_event TEXT;
  v_hook TEXT := NULL;
BEGIN
  IF p_to NOT IN ('pending', 'approved', 'rejected') THEN
    RAISE EXCEPTION 'site_attendance: unknown status %', p_to USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT m.role::text INTO v_role FROM public.org_members m
   WHERE m.org_id = p_org AND m.profile_id = p_actor AND m.status = 'active';
  IF v_role IS NULL OR v_role NOT IN ('owner', 'admin', 'manager') THEN
    RAISE EXCEPTION 'site_attendance: not allowed to review attendance' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_row FROM public.site_attendance_logs WHERE id = p_log AND org_id = p_org FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'site_attendance: record not found' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_row.approval_status = p_to THEN
    RAISE EXCEPTION 'site_attendance: already %', p_to USING ERRCODE = 'check_violation';
  END IF;

  v_is_revert := v_row.approval_status <> 'pending';
  IF v_is_revert AND v_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'site_attendance: only an owner or admin can revert a decision' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_role = 'manager' AND v_row.profile_id = p_actor THEN
    RAISE EXCEPTION 'site_attendance: you cannot review your own attendance' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (v_is_revert OR p_to = 'rejected') AND v_reason IS NULL THEN
    RAISE EXCEPTION 'site_attendance: a reason is required' USING ERRCODE = 'check_violation';
  END IF;

  v_new_sync := v_row.payroll_sync_status;
  IF v_row.approval_status = 'approved' AND p_to <> 'approved' THEN
    -- Leaving approval: anything payroll already has (or was about to get) must be reversed.
    IF v_row.payroll_sync_status IN ('queued', 'synced') THEN
      v_new_sync := 'reverted_needs_sync';
      v_hook := 'attendance.reverted';
    ELSIF v_row.payroll_sync_status = 'not_synced' THEN
      v_new_sync := 'not_synced';
    END IF;
  ELSIF p_to = 'approved' THEN
    v_hook := 'attendance.approved';
  END IF;

  v_event := CASE WHEN v_is_revert THEN 'reverted' WHEN p_to = 'approved' THEN 'approved' ELSE 'rejected' END;

  PERFORM set_config('app.site_attendance_transition', '1', true);
  UPDATE public.site_attendance_logs SET
    approval_status = p_to,
    reviewed_by = p_actor,
    reviewed_at = now(),
    review_note = v_reason,
    payroll_sync_status = v_new_sync,
    payroll_synced_at = CASE WHEN v_new_sync = 'not_synced' THEN NULL ELSE payroll_synced_at END
  WHERE id = p_log;
  PERFORM set_config('app.site_attendance_transition', '', true);

  INSERT INTO public.site_attendance_audit_logs
    (org_id, log_id, event, actor_profile_id, from_status, to_status, from_sync_status, to_sync_status, reason)
  VALUES (p_org, p_log, v_event, p_actor, v_row.approval_status, p_to, v_row.payroll_sync_status, v_new_sync, v_reason);

  RETURN jsonb_build_object(
    'id', p_log, 'event', v_event, 'webhook_event', v_hook,
    'from_status', v_row.approval_status, 'to_status', p_to,
    'from_sync_status', v_row.payroll_sync_status, 'to_sync_status', v_new_sync, 'actor_role', v_role
  );
END;
$$;

-- Payroll sync state. not_synced -> queued -> synced (queued -> not_synced cancels); reverted_needs_sync -> not_synced is an
-- admin acknowledging that payroll has been corrected. Only approved records can be queued or synced.
CREATE OR REPLACE FUNCTION public.site_attendance_mark_sync(
  p_org UUID, p_log UUID, p_actor UUID, p_to TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_role TEXT;
  v_row public.site_attendance_logs%ROWTYPE;
  v_event TEXT;
BEGIN
  IF p_to NOT IN ('not_synced', 'queued', 'synced') THEN
    RAISE EXCEPTION 'site_attendance: unknown sync status %', p_to USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT m.role::text INTO v_role FROM public.org_members m
   WHERE m.org_id = p_org AND m.profile_id = p_actor AND m.status = 'active';
  IF v_role IS NULL OR v_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'site_attendance: only an owner or admin can change payroll sync' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_row FROM public.site_attendance_logs WHERE id = p_log AND org_id = p_org FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'site_attendance: record not found' USING ERRCODE = 'no_data_found';
  END IF;

  IF p_to IN ('queued', 'synced') AND v_row.approval_status <> 'approved' THEN
    RAISE EXCEPTION 'site_attendance: only approved attendance can go to payroll' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT (
    (v_row.payroll_sync_status = 'not_synced' AND p_to = 'queued')
    OR (v_row.payroll_sync_status = 'queued' AND p_to = 'synced')
    OR (v_row.payroll_sync_status = 'queued' AND p_to = 'not_synced')
    OR (v_row.payroll_sync_status = 'reverted_needs_sync' AND p_to = 'not_synced')
  ) THEN
    RAISE EXCEPTION 'site_attendance: cannot move payroll sync from % to %', v_row.payroll_sync_status, p_to USING ERRCODE = 'check_violation';
  END IF;

  v_event := CASE p_to WHEN 'queued' THEN 'sync_queued' WHEN 'synced' THEN 'sync_done' ELSE 'sync_reset' END;

  PERFORM set_config('app.site_attendance_transition', '1', true);
  UPDATE public.site_attendance_logs SET
    payroll_sync_status = p_to,
    payroll_synced_at = CASE WHEN p_to = 'synced' THEN now() WHEN p_to = 'not_synced' THEN NULL ELSE payroll_synced_at END
  WHERE id = p_log;
  PERFORM set_config('app.site_attendance_transition', '', true);

  INSERT INTO public.site_attendance_audit_logs
    (org_id, log_id, event, actor_profile_id, from_status, to_status, from_sync_status, to_sync_status)
  VALUES (p_org, p_log, v_event, p_actor, v_row.approval_status, v_row.approval_status, v_row.payroll_sync_status, p_to);

  RETURN jsonb_build_object('id', p_log, 'event', v_event, 'from_sync_status', v_row.payroll_sync_status, 'to_sync_status', p_to);
END;
$$;

-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE public.site_attendance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_attendance_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.site_attendance_logs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.site_attendance_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.site_attendance_logs TO service_role;
GRANT SELECT, INSERT ON public.site_attendance_audit_logs TO service_role;

REVOKE ALL ON FUNCTION public.audit_site_attendance_log() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.audit_site_attendance_log() TO service_role;
REVOKE ALL ON FUNCTION public.site_attendance_transition(UUID, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.site_attendance_mark_sync(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.site_attendance_transition(UUID, UUID, UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.site_attendance_mark_sync(UUID, UUID, UUID, TEXT) TO service_role;

COMMIT;
