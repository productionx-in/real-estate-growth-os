-- 20260145 — Plot map measurements (Rio universal P2). Additive.
--   * plot_map_shapes.attrs   — what the layout prints with each plot: dimensions ("30'x40'"), area ("133.33 Sq.Yds"),
--                               facing, the width of the road it faces. Parsed to feet / square feet by the app
--                               (lib/plots/measure.ts). Small JSON object; '{}' when nothing is printed.
--   * plot_map_versions.measure — the map's scale (feet per picture pixel, from one edge of known length that staff or
--                               the workspace set, or from the printed dimensions) and the road widths read on the page.
-- Both change only while the version is a draft (or returned), like the outlines. save_plot_map_shapes keeps a shape's
-- attrs when the caller does not send any (older editors), so nothing is lost on save. Grants and RLS are unchanged:
-- both tables stay service-role only; the app authorises every caller on the server.
BEGIN;

ALTER TABLE public.plot_map_shapes ADD COLUMN IF NOT EXISTS attrs JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.plot_map_shapes DROP CONSTRAINT IF EXISTS plot_map_shapes_attrs_check;
ALTER TABLE public.plot_map_shapes ADD CONSTRAINT plot_map_shapes_attrs_check
  CHECK (jsonb_typeof(attrs) = 'object' AND octet_length(attrs::text) <= 1500);

ALTER TABLE public.plot_map_versions ADD COLUMN IF NOT EXISTS measure JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.plot_map_versions DROP CONSTRAINT IF EXISTS plot_map_versions_measure_check;
ALTER TABLE public.plot_map_versions ADD CONSTRAINT plot_map_versions_measure_check
  CHECK (jsonb_typeof(measure) = 'object' AND octet_length(measure::text) <= 65536);

-- The scale and roads are part of the drawing: fixed once the version leaves draft.
CREATE OR REPLACE FUNCTION public.guard_plot_map_version_measure()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status NOT IN ('draft', 'rejected') AND NEW.measure IS DISTINCT FROM OLD.measure THEN
    RAISE EXCEPTION 'plot map version: the scale changes only on a draft' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_plot_map_version_measure ON public.plot_map_versions;
CREATE TRIGGER trg_guard_plot_map_version_measure BEFORE UPDATE ON public.plot_map_versions
  FOR EACH ROW EXECUTE FUNCTION public.guard_plot_map_version_measure();
REVOKE ALL ON FUNCTION public.guard_plot_map_version_measure() FROM PUBLIC, anon, authenticated;

-- Same as 20260082, plus attrs: taken from the caller when sent as an object, otherwise kept (update) or '{}' (insert).
CREATE OR REPLACE FUNCTION public.save_plot_map_shapes(p_org UUID, p_version UUID, p_actor UUID, p_shapes JSONB)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v RECORD; s JSONB; sid UUID; n INTEGER := 0; new_unit UUID; prev JSONB; was JSONB; a JSONB;
BEGIN
  SELECT id, org_id, project_id, status INTO v FROM public.plot_map_versions WHERE id = p_version AND org_id = p_org FOR UPDATE;
  IF v IS NULL THEN RAISE EXCEPTION 'plot map version not found'; END IF;
  IF v.status NOT IN ('draft', 'rejected') THEN RAISE EXCEPTION 'plot map shape: only a draft version can be edited (this one is %)', v.status; END IF;
  IF jsonb_typeof(p_shapes) <> 'array' OR jsonb_array_length(p_shapes) > 2000 THEN RAISE EXCEPTION 'plot map shapes: invalid list'; END IF;

  -- Who linked what, before the save: an unchanged link keeps its original person and time.
  SELECT COALESCE(jsonb_object_agg(id::text, jsonb_build_object('unit', unit_id, 'by', linked_by, 'at', linked_at)), '{}'::jsonb)
    INTO prev FROM public.plot_map_shapes WHERE version_id = p_version;

  DELETE FROM public.plot_map_shapes
   WHERE version_id = p_version
     AND id NOT IN (SELECT (e->>'id')::uuid FROM jsonb_array_elements(p_shapes) e WHERE e->>'id' ~ '^[0-9a-f-]{36}$');
  -- Free every label and unit first, so swaps between existing shapes cannot trip the unique indexes mid-way.
  UPDATE public.plot_map_shapes SET label = '~' || left(id::text, 30), unit_id = NULL, linked_by = NULL, linked_at = NULL
   WHERE version_id = p_version;

  FOR s IN SELECT * FROM jsonb_array_elements(p_shapes) LOOP
    sid := CASE WHEN s->>'id' ~ '^[0-9a-f-]{36}$' THEN (s->>'id')::uuid END;
    new_unit := NULLIF(s->>'unit_id', '')::uuid;
    was := CASE WHEN sid IS NOT NULL THEN prev -> sid::text END;
    a := CASE WHEN jsonb_typeof(s->'attrs') = 'object' THEN s->'attrs' END;
    IF sid IS NOT NULL AND EXISTS (SELECT 1 FROM public.plot_map_shapes WHERE id = sid AND version_id = p_version) THEN
      UPDATE public.plot_map_shapes SET
        label = btrim(s->>'label'), kind = COALESCE(s->>'kind', 'polygon'), points = s->'points', unit_id = new_unit,
        attrs = COALESCE(a, attrs),
        linked_by = CASE WHEN new_unit IS NULL THEN NULL
                         WHEN (was->>'unit')::uuid IS NOT DISTINCT FROM new_unit THEN (was->>'by')::uuid ELSE p_actor END,
        linked_at = CASE WHEN new_unit IS NULL THEN NULL
                         WHEN (was->>'unit')::uuid IS NOT DISTINCT FROM new_unit THEN COALESCE((was->>'at')::timestamptz, now()) ELSE now() END,
        updated_by = p_actor
      WHERE id = sid;
    ELSE
      INSERT INTO public.plot_map_shapes (org_id, project_id, version_id, label, kind, points, attrs, unit_id, linked_by, linked_at, created_by, updated_by)
      VALUES (v.org_id, v.project_id, p_version, btrim(s->>'label'), COALESCE(s->>'kind', 'polygon'), s->'points', COALESCE(a, '{}'::jsonb), new_unit,
              CASE WHEN new_unit IS NOT NULL THEN p_actor END, CASE WHEN new_unit IS NOT NULL THEN now() END, p_actor, p_actor);
    END IF;
    n := n + 1;
  END LOOP;
  IF v.status = 'rejected' THEN UPDATE public.plot_map_versions SET status = 'draft' WHERE id = p_version; END IF;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.save_plot_map_shapes(UUID, UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_plot_map_shapes(UUID, UUID, UUID, JSONB) TO service_role;

COMMIT;
