-- 20260142_virtual_sales_gallery.sql
-- Virtual Sales Gallery, part 1 (B1): a per-project switch, and the aerial image behind the plot outlines.
--   * project_gallery: one row per project. enabled = the "Virtual Sales Gallery" tab is shown to the workspace
--     (the plan add-on will gate it later; until then the switch is how a pilot client gets it). aerial_* = an
--     optional 3D aerial of the masterplan, same framing as the live map's page image, stored as WebP derivatives
--     (a desktop one up to 4096 px and a mobile one up to 2048 px) in the private gallery-assets bucket.
--     Images never live in Postgres: only their storage paths and sizes.
--   * The browser never touches this table or the bucket: the server (service_role) checks the caller's role,
--     the workspace and the project on every read and write. Nothing here is public; public pages (B3) will read
--     through a published-only function added then.
-- Additive. Server-only (RLS on, no client privileges).

BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('gallery-assets', 'gallery-assets', false, 16777216, ARRAY['image/webp', 'image/png', 'image/jpeg'])
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.project_gallery (
  project_id        UUID PRIMARY KEY REFERENCES public.projects(id) ON DELETE CASCADE,
  org_id            UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  enabled           BOOLEAN NOT NULL DEFAULT false,
  aerial_path       TEXT CHECK (aerial_path IS NULL OR aerial_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9_.-]{1,80}$'),
  aerial_mobile_path TEXT CHECK (aerial_mobile_path IS NULL OR aerial_mobile_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9_.-]{1,80}$'),
  aerial_width      INTEGER CHECK (aerial_width IS NULL OR aerial_width BETWEEN 1 AND 4096),
  aerial_height     INTEGER CHECK (aerial_height IS NULL OR aerial_height BETWEEN 1 AND 4096),
  updated_by        UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT project_gallery_aerial_together CHECK (
    (aerial_path IS NULL) = (aerial_mobile_path IS NULL) AND (aerial_path IS NULL) = (aerial_width IS NULL) AND (aerial_path IS NULL) = (aerial_height IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_project_gallery_org ON public.project_gallery (org_id);

-- The row's workspace must be its project's workspace (a cross-tenant id is refused here, not only in the app).
CREATE OR REPLACE FUNCTION public.guard_project_gallery()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.id = NEW.project_id AND p.org_id = NEW.org_id) THEN
    RAISE EXCEPTION 'gallery: project is not in this workspace' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.org_id IS DISTINCT FROM OLD.org_id) THEN
    RAISE EXCEPTION 'gallery: a project cannot move workspace' USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_project_gallery ON public.project_gallery;
CREATE TRIGGER trg_guard_project_gallery BEFORE INSERT OR UPDATE ON public.project_gallery
  FOR EACH ROW EXECUTE FUNCTION public.guard_project_gallery();
REVOKE ALL ON FUNCTION public.guard_project_gallery() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.project_gallery ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_gallery FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.project_gallery TO service_role;

COMMIT;
