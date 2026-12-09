-- 20260143_unit_type_visuals.sql
-- Virtual Sales Gallery, part 2 (B2): typology visual packs, uploaded once per unit type and reused by every unit of
-- that type, plus the cutaway floor viewer's floors and a Room Specifications list.
--   * unit_type_visuals: one pack per typology in a project (e.g. "3 BHK · Type A"). view_mode = 'plan' (a 2D plan per
--     floor) or 'turntable' (a 24-36 frame WebP turn-around, stored as numbered files under frames_prefix).
--   * unit_type_floors: Ground / First / Terrace tabs of a pack, each with a desktop and a mobile WebP of the plan.
--   * unit_type_rooms: the Room Specifications panel (name, dimensions text, area, note), optionally pinned on the plan.
--   * inventory_items_all.visual_type_id: which pack a unit uses (nullable; units without one simply show no pack).
-- Images never live in Postgres: only storage paths and sizes (private gallery-assets bucket from 20260142).
-- Server-only like 20260142: RLS on, no client privileges; the server checks role, workspace and project each time.
-- Additive.

BEGIN;

CREATE TABLE IF NOT EXISTS public.unit_type_visuals (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  project_id      UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name            TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  view_mode       TEXT NOT NULL DEFAULT 'plan' CHECK (view_mode IN ('plan', 'turntable')),
  frame_count     INTEGER CHECK (frame_count IS NULL OR frame_count BETWEEN 24 AND 36),
  frames_prefix   TEXT CHECK (frames_prefix IS NULL OR frames_prefix ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9_.-]{1,80}$'),
  sort_order      INTEGER NOT NULL DEFAULT 0,
  updated_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT unit_type_visuals_turntable_frames CHECK ((view_mode = 'turntable') = (frame_count IS NOT NULL AND frames_prefix IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_unit_type_visuals_name ON public.unit_type_visuals (project_id, lower(btrim(name)));
CREATE INDEX IF NOT EXISTS idx_unit_type_visuals_org ON public.unit_type_visuals (org_id, project_id);

CREATE TABLE IF NOT EXISTS public.unit_type_floors (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  visual_id         UUID NOT NULL REFERENCES public.unit_type_visuals(id) ON DELETE CASCADE,
  label             TEXT NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 24),
  sort_order        INTEGER NOT NULL DEFAULT 0,
  plan_path         TEXT CHECK (plan_path IS NULL OR plan_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9_.-]{1,80}$'),
  plan_mobile_path  TEXT CHECK (plan_mobile_path IS NULL OR plan_mobile_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9_.-]{1,80}$'),
  plan_width        INTEGER CHECK (plan_width IS NULL OR plan_width BETWEEN 1 AND 4096),
  plan_height       INTEGER CHECK (plan_height IS NULL OR plan_height BETWEEN 1 AND 4096),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT unit_type_floors_plan_together CHECK (
    (plan_path IS NULL) = (plan_mobile_path IS NULL) AND (plan_path IS NULL) = (plan_width IS NULL) AND (plan_path IS NULL) = (plan_height IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_unit_type_floors_label ON public.unit_type_floors (visual_id, lower(btrim(label)));
CREATE INDEX IF NOT EXISTS idx_unit_type_floors_org ON public.unit_type_floors (org_id, visual_id);

CREATE TABLE IF NOT EXISTS public.unit_type_rooms (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  floor_id    UUID NOT NULL REFERENCES public.unit_type_floors(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  dimensions  TEXT CHECK (dimensions IS NULL OR char_length(dimensions) <= 40),
  area_sqft   NUMERIC(8,2) CHECK (area_sqft IS NULL OR (area_sqft > 0 AND area_sqft < 100000)),
  note        TEXT CHECK (note IS NULL OR char_length(note) <= 200),
  pin_x       NUMERIC(5,4) CHECK (pin_x IS NULL OR pin_x BETWEEN 0 AND 1),
  pin_y       NUMERIC(5,4) CHECK (pin_y IS NULL OR pin_y BETWEEN 0 AND 1),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT unit_type_rooms_pin_together CHECK ((pin_x IS NULL) = (pin_y IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_unit_type_rooms_org ON public.unit_type_rooms (org_id, floor_id);

-- The workspace of a pack must be its project's; a floor's must be its pack's; a room's its floor's. Refused here, not only in the app.
CREATE OR REPLACE FUNCTION public.guard_unit_type_visuals()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'unit_type_visuals' THEN
    IF NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.id = NEW.project_id AND p.org_id = NEW.org_id) THEN
      RAISE EXCEPTION 'gallery: project is not in this workspace' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.project_id IS DISTINCT FROM OLD.project_id) THEN
      RAISE EXCEPTION 'gallery: a pack cannot move' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF TG_TABLE_NAME = 'unit_type_floors' THEN
    IF NOT EXISTS (SELECT 1 FROM public.unit_type_visuals v WHERE v.id = NEW.visual_id AND v.org_id = NEW.org_id) THEN
      RAISE EXCEPTION 'gallery: pack is not in this workspace' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.visual_id IS DISTINCT FROM OLD.visual_id) THEN
      RAISE EXCEPTION 'gallery: a floor cannot move' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF TG_TABLE_NAME = 'unit_type_rooms' THEN
    IF NOT EXISTS (SELECT 1 FROM public.unit_type_floors f WHERE f.id = NEW.floor_id AND f.org_id = NEW.org_id) THEN
      RAISE EXCEPTION 'gallery: floor is not in this workspace' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.floor_id IS DISTINCT FROM OLD.floor_id) THEN
      RAISE EXCEPTION 'gallery: a room cannot move' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_TABLE_NAME <> 'unit_type_rooms' THEN NEW.updated_at := now(); END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_unit_type_visuals() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_unit_type_visuals ON public.unit_type_visuals;
CREATE TRIGGER trg_guard_unit_type_visuals BEFORE INSERT OR UPDATE ON public.unit_type_visuals
  FOR EACH ROW EXECUTE FUNCTION public.guard_unit_type_visuals();
DROP TRIGGER IF EXISTS trg_guard_unit_type_floors ON public.unit_type_floors;
CREATE TRIGGER trg_guard_unit_type_floors BEFORE INSERT OR UPDATE ON public.unit_type_floors
  FOR EACH ROW EXECUTE FUNCTION public.guard_unit_type_visuals();
DROP TRIGGER IF EXISTS trg_guard_unit_type_rooms ON public.unit_type_rooms;
CREATE TRIGGER trg_guard_unit_type_rooms BEFORE INSERT OR UPDATE ON public.unit_type_rooms
  FOR EACH ROW EXECUTE FUNCTION public.guard_unit_type_visuals();

ALTER TABLE public.unit_type_visuals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unit_type_floors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unit_type_rooms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.unit_type_visuals, public.unit_type_floors, public.unit_type_rooms FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.unit_type_visuals, public.unit_type_floors, public.unit_type_rooms TO service_role;

-- A unit's pack. New column goes on inventory_items_all (see 20260134); the view is then refreshed to include it.
ALTER TABLE public.inventory_items_all ADD COLUMN IF NOT EXISTS visual_type_id UUID REFERENCES public.unit_type_visuals(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_inventory_items_all_visual ON public.inventory_items_all (visual_type_id) WHERE visual_type_id IS NOT NULL;

-- The pack must belong to the unit's own project (and so workspace).
CREATE OR REPLACE FUNCTION public.guard_inventory_visual_type()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.visual_type_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.unit_type_visuals v WHERE v.id = NEW.visual_type_id AND v.project_id = NEW.project_id AND v.org_id = NEW.org_id) THEN
    RAISE EXCEPTION 'gallery: pack belongs to another project' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_inventory_visual_type() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_guard_inventory_visual_type ON public.inventory_items_all;
CREATE TRIGGER trg_guard_inventory_visual_type BEFORE INSERT OR UPDATE OF visual_type_id ON public.inventory_items_all
  FOR EACH ROW EXECUTE FUNCTION public.guard_inventory_visual_type();

-- Refresh the live-units view so it exposes the new column. Appending a column keeps its privileges and dependants.
CREATE OR REPLACE VIEW public.inventory_items WITH (security_invoker = true) AS
  SELECT * FROM public.inventory_items_all WHERE deleted_at IS NULL;

COMMIT;
