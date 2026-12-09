-- 20260144_gallery_tour.sql
-- Virtual Sales Gallery, part 3 (B3): the 360° tour. Equirectangular (2:1) panoramas per project, shown in the gallery tab
-- and, once the workspace publishes it, on the public /p/<slug>/tour page.
--   * gallery_tour_scenes: one row per panorama (name, desktop + mobile WebP paths and sizes). Images never live in Postgres.
--   * project_gallery.tour_public: the explicit publish switch for the public page (default false).
-- Server-only like 20260142/20260143: RLS on, no client privileges; the server checks role, workspace and project each time.
-- The public page reads through the server after resolving the project from its published microsite slug.
-- Additive.

BEGIN;

CREATE TABLE IF NOT EXISTS public.gallery_tour_scenes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  project_id   UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name         TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  pano_path    TEXT NOT NULL CHECK (pano_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9_.-]{1,80}$'),
  pano_mobile_path TEXT NOT NULL CHECK (pano_mobile_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9_.-]{1,80}$'),
  width        INTEGER NOT NULL CHECK (width BETWEEN 2048 AND 4096),
  height       INTEGER NOT NULL CHECK (height BETWEEN 1024 AND 2048),
  sort_order   INTEGER NOT NULL DEFAULT 0,
  created_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_gallery_tour_scenes_project ON public.gallery_tour_scenes (org_id, project_id, sort_order);

-- The workspace of a scene must be its project's, and it cannot move.
CREATE OR REPLACE FUNCTION public.guard_gallery_tour_scenes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.id = NEW.project_id AND p.org_id = NEW.org_id) THEN
    RAISE EXCEPTION 'gallery: project is not in this workspace' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.project_id IS DISTINCT FROM OLD.project_id) THEN
    RAISE EXCEPTION 'gallery: a scene cannot move' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_gallery_tour_scenes() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_guard_gallery_tour_scenes ON public.gallery_tour_scenes;
CREATE TRIGGER trg_guard_gallery_tour_scenes BEFORE INSERT OR UPDATE ON public.gallery_tour_scenes
  FOR EACH ROW EXECUTE FUNCTION public.guard_gallery_tour_scenes();

ALTER TABLE public.gallery_tour_scenes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gallery_tour_scenes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gallery_tour_scenes TO service_role;

ALTER TABLE public.project_gallery ADD COLUMN IF NOT EXISTS tour_public BOOLEAN NOT NULL DEFAULT false;

COMMIT;
