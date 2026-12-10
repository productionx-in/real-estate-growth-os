-- 20260146_walk_in_links.sql
-- Site walk-in QR check-in: one QR code per project (or several, e.g. one per desk). The QR carries a random
-- token; only its SHA-256 hash is stored, so a database reader cannot recover a working link.
--   * Server-only: RLS on, no privilege for anon/authenticated; every read and write goes through the server
--     (service_role), which checks the caller's role and workspace, and for the public form resolves the token.
--   * The link's workspace must be its project's workspace (refused here, not only in the app).
--   * Revoking sets revoked_at; a revoked or unknown token behaves identically to the public.
-- Additive. No new lead source: 'walk_in' already exists in lead_source.

BEGIN;

CREATE TABLE IF NOT EXISTS public.walk_in_links (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  project_id  UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  label       TEXT NOT NULL DEFAULT 'Sales lounge' CHECK (char_length(label) BETWEEN 1 AND 80),
  created_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_walk_in_links_project ON public.walk_in_links (org_id, project_id) WHERE revoked_at IS NULL;

CREATE OR REPLACE FUNCTION public.guard_walk_in_link()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.id = NEW.project_id AND p.org_id = NEW.org_id) THEN
    RAISE EXCEPTION 'walk-in: project is not in this workspace' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.project_id IS DISTINCT FROM OLD.project_id OR NEW.token_hash IS DISTINCT FROM OLD.token_hash) THEN
    RAISE EXCEPTION 'walk-in: a link cannot move or change its token' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_walk_in_link ON public.walk_in_links;
CREATE TRIGGER trg_guard_walk_in_link BEFORE INSERT OR UPDATE ON public.walk_in_links
  FOR EACH ROW EXECUTE FUNCTION public.guard_walk_in_link();
REVOKE ALL ON FUNCTION public.guard_walk_in_link() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.walk_in_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.walk_in_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.walk_in_links TO service_role;

COMMIT;
