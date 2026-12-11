-- 20260149_project_landmarks.sql
-- Nearby & Connectivity (hospitals, schools, parks, transit, shopping, landmarks around a project):
--   * project_landmarks — a cached list per project with distance and drive time, so the team panel and the public
--     shared plot map never call a paid Maps API. Rows come from an admin's "Auto-fetch nearby" (Google Places, only when
--     GOOGLE_MAPS_SERVER_KEY is set) or are added by hand. Admins can hide a place from buyers and reorder the list.
--   * projects.geofence_radius_m — how close a rep must be to count as "at the site" (used by site attendance).
--   * projects.landmarks_fetched_at — when Auto-fetch last ran, so it can't be pressed repeatedly (each press costs money).
-- Server-only: RLS on, no client privileges; the API reads and writes it after checking the caller's role, and the public
-- map reads only rows marked visible. Projects already carry latitude/longitude (20260049). Additive only.

BEGIN;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS geofence_radius_m     INTEGER NOT NULL DEFAULT 300 CHECK (geofence_radius_m BETWEEN 25 AND 5000),
  ADD COLUMN IF NOT EXISTS landmarks_fetched_at  TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.project_landmarks (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                 UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  project_id             UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name                   TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  category               TEXT NOT NULL CHECK (category IN ('hospital', 'school', 'park', 'transit', 'shopping', 'landmark')),
  lat                    DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng                    DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  distance_km            NUMERIC(7, 2) CHECK (distance_km IS NULL OR distance_km >= 0),
  drive_minutes          INTEGER CHECK (drive_minutes IS NULL OR drive_minutes BETWEEN 0 AND 1440),
  -- Where the drive time came from: Google's route, typed in by an admin, or a straight-line estimate (shown with "~").
  drive_source           TEXT NOT NULL DEFAULT 'manual' CHECK (drive_source IN ('google', 'manual', 'estimate')),
  google_place_id        TEXT CHECK (google_place_id IS NULL OR char_length(google_place_id) BETWEEN 1 AND 300),
  is_custom              BOOLEAN NOT NULL DEFAULT false,
  is_visible_to_clients  BOOLEAN NOT NULL DEFAULT true,
  sort_order             INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 100000),
  created_by             UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_project_landmarks_project ON public.project_landmarks (project_id, sort_order, created_at);
CREATE INDEX IF NOT EXISTS idx_project_landmarks_org ON public.project_landmarks (org_id);
-- One row per Google place per project: a re-fetch updates it instead of adding a duplicate.
CREATE UNIQUE INDEX IF NOT EXISTS uq_project_landmarks_place ON public.project_landmarks (project_id, google_place_id) WHERE google_place_id IS NOT NULL;

-- A landmark belongs to a project of the same workspace, its identity never moves, and one project keeps a sensible
-- number of them (the public drawer is a short list, not a directory).
CREATE OR REPLACE FUNCTION public.guard_project_landmark()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.id = NEW.project_id AND p.org_id = NEW.org_id) THEN
      RAISE EXCEPTION 'project landmark: the project is not in this workspace' USING ERRCODE = '23514';
    END IF;
    IF (SELECT count(*) FROM public.project_landmarks l WHERE l.project_id = NEW.project_id) >= 60 THEN
      RAISE EXCEPTION 'project landmark: a project can list at most 60 places' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.project_id IS DISTINCT FROM OLD.project_id THEN
    RAISE EXCEPTION 'project landmark: a place cannot move to another project' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN NEW.updated_at := now(); END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_project_landmark ON public.project_landmarks;
CREATE TRIGGER trg_guard_project_landmark BEFORE INSERT OR UPDATE ON public.project_landmarks
  FOR EACH ROW EXECUTE FUNCTION public.guard_project_landmark();

ALTER TABLE public.project_landmarks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_landmarks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_landmarks TO service_role;

COMMIT;
