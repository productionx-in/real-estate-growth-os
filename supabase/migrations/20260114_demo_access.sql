-- 20260114_demo_access.sql
-- The showcase demo login, managed by Platform Owners/admins in the console (Platform Admin → Demo access).
--
--   * public.demo_access: one row — on/off, the demo workspace and the demo sign-in account. Service role only.
--   * The demo workspace is an organisation with is_demo = true. Until now is_demo could only be set on a marked
--     non-production database (20260063). It may now also be set by public.demo_showcase_create_org(), which
--     creates exactly ONE showcase workspace and records it in demo_access. is_demo stays immutable, so a real
--     organisation can never become the demo, and the demo can never become real.
--   * public.demo_showcase_purge_org() deletes the showcase workspace's records (for "Reset sample data"); it
--     refuses any organisation that is not the recorded showcase AND is_demo.
-- Customer data is never touched: every delete is limited to the showcase organisation id.

BEGIN;

CREATE TABLE IF NOT EXISTS public.demo_access (
  singleton     BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled       BOOLEAN NOT NULL DEFAULT false,
  org_id        UUID REFERENCES public.organisations(id) ON DELETE SET NULL,
  auth_user_id  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  email         TEXT CHECK (email IS NULL OR char_length(email) <= 254),
  seeded_at     TIMESTAMPTZ,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by    UUID REFERENCES auth.users(id) ON DELETE SET NULL
);
COMMENT ON TABLE public.demo_access IS
  'The showcase demo login (one row): enabled flag, the is_demo workspace and its sign-in account. Server-only.';
ALTER TABLE public.demo_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.demo_access FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.demo_access TO service_role;

-- is_demo at insert: a marked non-production database, or the showcase function below (transaction-local flag).
CREATE OR REPLACE FUNCTION public.guard_organisation_demo_flag()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_demo AND NOT public.demo_environment_allowed()
       AND coalesce(current_setting('regrow.demo_showcase', true), '') <> 'on' THEN
      RAISE EXCEPTION 'Demo organisations can only be created on a database marked as staging, local or preview'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSIF NEW.is_demo IS DISTINCT FROM OLD.is_demo THEN
    RAISE EXCEPTION 'organisations.is_demo cannot be changed after the organisation is created'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.demo_showcase_create_org(p_name TEXT, p_slug TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE v_org UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM public.demo_access d JOIN public.organisations o ON o.id = d.org_id) THEN
    RAISE EXCEPTION 'The demo workspace already exists' USING ERRCODE = 'unique_violation';
  END IF;
  PERFORM set_config('regrow.demo_showcase', 'on', true);
  INSERT INTO public.organisations (name, slug, type, plan, is_demo)
  VALUES (p_name, p_slug, 'developer', 'free', true)
  RETURNING id INTO v_org;
  PERFORM set_config('regrow.demo_showcase', '', true);
  INSERT INTO public.demo_access (singleton, org_id, updated_at) VALUES (true, v_org, now())
  ON CONFLICT (singleton) DO UPDATE SET org_id = EXCLUDED.org_id, updated_at = now();
  RETURN v_org;
END;
$$;
REVOKE ALL ON FUNCTION public.demo_showcase_create_org(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.demo_showcase_create_org(TEXT, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.demo_showcase_purge_org(p_org UUID)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_orgs UUID[] := ARRAY[p_org];
  v_pass INTEGER;
  v_progress BOOLEAN;
  v_rows BIGINT;
  v_total BIGINT := 0;
  v_ref RECORD;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.demo_access d JOIN public.organisations o ON o.id = d.org_id
    WHERE d.org_id = p_org AND o.is_demo
  ) THEN
    RAISE EXCEPTION 'demo_showcase_purge_org refused: not the demo workspace' USING ERRCODE = 'insufficient_privilege';
  END IF;

  FOR v_pass IN 1..12 LOOP
    v_progress := false;
    FOR v_ref IN
      SELECT DISTINCT c.table_name, c.column_name
      FROM information_schema.columns c
      JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
        AND c.column_name IN ('org_id', 'developer_org_id', 'agency_org_id', 'linked_org_id')
        AND c.data_type = 'uuid'
        AND c.table_name NOT IN ('organisations', 'demo_access')
      ORDER BY c.table_name
    LOOP
      BEGIN
        IF v_ref.column_name = 'linked_org_id' THEN
          EXECUTE format('UPDATE public.%I SET linked_org_id = NULL WHERE linked_org_id = ANY ($1)', v_ref.table_name) USING v_orgs;
        ELSE
          EXECUTE format('DELETE FROM public.%I WHERE %I = ANY ($1)', v_ref.table_name, v_ref.column_name) USING v_orgs;
        END IF;
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows > 0 THEN v_progress := true; v_total := v_total + v_rows; END IF;
      EXCEPTION WHEN foreign_key_violation OR raise_exception OR insufficient_privilege THEN
        NULL;
      END;
    END LOOP;
    BEGIN
      DELETE FROM public.organisations WHERE id = p_org AND is_demo;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      v_total := v_total + v_rows;
    EXCEPTION WHEN foreign_key_violation THEN
      v_rows := 0;
    END;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.organisations WHERE id = p_org);
    IF NOT v_progress THEN EXIT; END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public.organisations WHERE id = p_org) THEN
    DELETE FROM public.organisations WHERE id = p_org AND is_demo; -- surfaces the blocking record
  END IF;
  UPDATE public.demo_access SET org_id = NULL, seeded_at = NULL, updated_at = now() WHERE singleton;
  RETURN v_total;
END;
$$;
REVOKE ALL ON FUNCTION public.demo_showcase_purge_org(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.demo_showcase_purge_org(UUID) TO service_role;

COMMIT;
