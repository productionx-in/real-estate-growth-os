-- 20260140 — Tower floor plans on plot map versions (PR 2c). Additive: a map version is either the project's
-- masterplan (default, unchanged) or a typical floor plan of one tower, mapped once and bound to a floor range
-- (e.g. floors 2..14). Selecting any floor in that range overlays that floor's live inventory statuses, matching
-- each outline to a unit by stack position (the "01", "02" suffix of the unit number). No data is changed.
BEGIN;

ALTER TABLE public.plot_map_versions
  ADD COLUMN IF NOT EXISTS view_type  TEXT NOT NULL DEFAULT 'masterplan',
  ADD COLUMN IF NOT EXISTS tower_name TEXT,
  ADD COLUMN IF NOT EXISTS floor_from INTEGER,
  ADD COLUMN IF NOT EXISTS floor_to   INTEGER;

ALTER TABLE public.plot_map_versions DROP CONSTRAINT IF EXISTS plot_map_versions_view_type_check;
ALTER TABLE public.plot_map_versions ADD CONSTRAINT plot_map_versions_view_type_check CHECK (view_type IN ('masterplan', 'tower_floor_plan'));

ALTER TABLE public.plot_map_versions DROP CONSTRAINT IF EXISTS plot_map_versions_tower_binding_check;
ALTER TABLE public.plot_map_versions ADD CONSTRAINT plot_map_versions_tower_binding_check CHECK (
  (view_type = 'masterplan' AND tower_name IS NULL AND floor_from IS NULL AND floor_to IS NULL)
  OR (view_type = 'tower_floor_plan'
      AND tower_name IS NOT NULL AND char_length(btrim(tower_name)) BETWEEN 1 AND 60
      AND floor_from IS NOT NULL AND floor_to IS NOT NULL
      AND floor_from BETWEEN -5 AND 300 AND floor_to BETWEEN -5 AND 300 AND floor_from <= floor_to)
);

-- The binding is set while the version is still being drawn; once it is in review, approved, published or history it is fixed.
CREATE OR REPLACE FUNCTION public.guard_plot_map_version_tower()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status NOT IN ('draft', 'rejected')
     AND (NEW.view_type IS DISTINCT FROM OLD.view_type OR NEW.tower_name IS DISTINCT FROM OLD.tower_name
          OR NEW.floor_from IS DISTINCT FROM OLD.floor_from OR NEW.floor_to IS DISTINCT FROM OLD.floor_to) THEN
    RAISE EXCEPTION 'plot map version: the tower and floor range change only on a draft' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_plot_map_version_tower ON public.plot_map_versions;
CREATE TRIGGER trg_guard_plot_map_version_tower BEFORE INSERT OR UPDATE ON public.plot_map_versions
  FOR EACH ROW EXECUTE FUNCTION public.guard_plot_map_version_tower();
REVOKE ALL ON FUNCTION public.guard_plot_map_version_tower() FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_plot_map_versions_view ON public.plot_map_versions (org_id, project_id, view_type) WHERE view_type = 'tower_floor_plan';

COMMIT;
