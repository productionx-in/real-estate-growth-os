-- 20260134_inventory_unit_delete.sql — deleting a unit works once nothing ACTIVE holds it.
--
-- Bug: a unit could not be deleted after its booking was released. The app counted every booking, cancelled ones
-- included, and bookings.inventory_id is ON DELETE RESTRICT, so even with the count fixed the delete failed.
--
-- Now:
--   * Only an active booking (draft, confirmed, agreement signed, registered), an active hold or blocking, or a sold
--     unit stops a delete. The refusal names the booking so the screen can link to it.
--   * A unit linked to a plot map is unlinked; its shape stays on the map as "unlinked".
--   * A unit with only past (cancelled) bookings is ARCHIVED, not erased, so the booking history keeps its unit:
--     public.inventory_items becomes a view of live units over public.inventory_items_all (same pattern as leads,
--     20260073). Every query, function and screen keeps using public.inventory_items and stops seeing archived units.
--     The unit number is free again (unique only among live units).
--   * A unit with no history at all is deleted as before.
--
-- FOR FUTURE MIGRATIONS: ALTER TABLE public.inventory_items_all (not public.inventory_items) to add a column, then
-- recreate the view with the same definition so the column appears in it.

BEGIN;

ALTER TABLE public.inventory_items RENAME TO inventory_items_all;
ALTER TABLE public.inventory_items_all
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_inventory_items_all_archived ON public.inventory_items_all (org_id, deleted_at) WHERE deleted_at IS NOT NULL;

-- Unit numbers are unique among live units only.
ALTER TABLE public.inventory_items_all DROP CONSTRAINT IF EXISTS inventory_items_project_id_unit_number_key;
DROP INDEX IF EXISTS public.idx_inventory_project_unit_ci;
CREATE UNIQUE INDEX inventory_items_project_unit_live_key ON public.inventory_items_all (project_id, unit_number) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX idx_inventory_project_unit_ci ON public.inventory_items_all (project_id, lower(btrim(unit_number))) WHERE deleted_at IS NULL;

CREATE VIEW public.inventory_items WITH (security_invoker = true) AS
  SELECT * FROM public.inventory_items_all WHERE deleted_at IS NULL;

-- The view gets exactly the privileges the table has (row-level security on the table still decides the rows).
DO $$
DECLARE g RECORD;
BEGIN
  FOR g IN SELECT grantee, privilege_type FROM information_schema.role_table_grants
           WHERE table_schema = 'public' AND table_name = 'inventory_items_all' AND grantee IN ('anon', 'authenticated', 'service_role')
  LOOP
    EXECUTE format('GRANT %s ON public.inventory_items TO %I', g.privilege_type, g.grantee);
  END LOOP;
END $$;

-- What stops a delete, or NULL when nothing does. Shared by the single and bulk delete.
CREATE OR REPLACE FUNCTION public.inventory_unit_delete_blocker(p_unit UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_booking RECORD; v_status public.inventory_status;
BEGIN
  SELECT id, booking_number, status INTO v_booking FROM public.bookings
   WHERE inventory_id = p_unit AND status IN ('draft', 'confirmed', 'agreement_signed', 'registered')
   ORDER BY created_at DESC LIMIT 1;
  IF v_booking.id IS NOT NULL THEN
    RETURN jsonb_build_object('reason', 'active_booking', 'booking_id', v_booking.id, 'booking_number', v_booking.booking_number, 'booking_status', v_booking.status);
  END IF;
  IF EXISTS (SELECT 1 FROM public.unit_holds WHERE inventory_id = p_unit AND status = 'active') THEN
    RETURN jsonb_build_object('reason', 'active_hold');
  END IF;
  IF EXISTS (SELECT 1 FROM public.inventory_blockings WHERE inventory_id = p_unit AND status = 'active') THEN
    RETURN jsonb_build_object('reason', 'active_blocking');
  END IF;
  SELECT status INTO v_status FROM public.inventory_items_all WHERE id = p_unit;
  IF v_status = 'sold' THEN RETURN jsonb_build_object('reason', 'sold'); END IF;
  RETURN NULL;
END;
$$;

-- Plot-map shapes are frozen outside a draft (20260082). One exception: a shape may drop its link to a unit that has
-- been deleted or archived, changing nothing else — on any version, whatever the add-on state — so a published map
-- keeps the shape, unlinked, instead of blocking the delete.
CREATE OR REPLACE FUNCTION public.guard_plot_map_shape()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v RECORD; r RECORD;
BEGIN
  r := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  IF TG_OP = 'UPDATE' AND (NEW.org_id <> OLD.org_id OR NEW.project_id <> OLD.project_id OR NEW.version_id <> OLD.version_id) THEN
    RAISE EXCEPTION 'plot map shape: organisation, project and version cannot change';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.unit_id IS NOT NULL AND NEW.unit_id IS NULL
     AND NEW.label = OLD.label AND NEW.kind = OLD.kind AND NEW.points = OLD.points AND NEW.source = OLD.source
     AND NOT EXISTS (SELECT 1 FROM public.inventory_items_all WHERE id = OLD.unit_id AND deleted_at IS NULL) THEN
    NEW.linked_at := NULL; NEW.linked_by := NULL; NEW.updated_at := now();
    RETURN NEW;
  END IF;
  SELECT org_id, project_id, status INTO v FROM public.plot_map_versions WHERE id = r.version_id;
  IF v IS NULL OR v.org_id <> r.org_id OR v.project_id <> r.project_id THEN
    RAISE EXCEPTION 'plot map shape: version belongs to another organisation or project';
  END IF;
  IF v.status NOT IN ('draft', 'rejected') THEN
    -- A version being deleted with its map takes its shapes with it (cascade); everything else is frozen.
    IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public.plot_map_versions WHERE id = r.version_id) THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'plot map shape: only a draft version can be edited (this one is %)', v.status;
  END IF;
  IF public.project_addon_state(r.project_id, 'plot_maps') <> 'active' THEN
    RAISE EXCEPTION 'plot map shape: the Interactive Plot Map add-on is not active for this project' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF NEW.unit_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.inventory_items WHERE id = NEW.unit_id AND org_id = NEW.org_id AND project_id = NEW.project_id) THEN
      RAISE EXCEPTION 'plot map shape: unit belongs to another organisation or project';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.guard_plot_map_shape() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_plot_map_shape() TO service_role;

-- Delete (or archive) one unit. Owners and admins only — the API checks before calling. Returns
-- {result: 'deleted' | 'archived' | 'blocked', blocker?, unlinked_shapes}.
CREATE OR REPLACE FUNCTION public.delete_inventory_unit(p_unit UUID, p_org UUID, p_actor UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_unit RECORD; v_blocker JSONB; v_shapes INT := 0; v_links INT := 0; v_history BOOLEAN;
BEGIN
  SELECT id, unit_number, status, project_id INTO v_unit FROM public.inventory_items_all
   WHERE id = p_unit AND org_id = p_org AND deleted_at IS NULL FOR UPDATE;
  IF v_unit.id IS NULL THEN RAISE EXCEPTION 'inventory: unit not found' USING ERRCODE = 'no_data_found'; END IF;
  v_blocker := public.inventory_unit_delete_blocker(p_unit);
  IF v_blocker IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'blocked', 'blocker', v_blocker, 'unit_number', v_unit.unit_number);
  END IF;

  -- Remove (or archive) the unit first, then unlink its plot-map shapes: the shape guard lets a shape on any version,
  -- published included, drop a link to a unit that is gone — and nothing else (guard below). The shape stays.
  v_history := EXISTS (SELECT 1 FROM public.bookings WHERE inventory_id = p_unit);
  DELETE FROM public.plot_layout_links WHERE unit_id = p_unit;
  GET DIAGNOSTICS v_links = ROW_COUNT;
  IF v_history THEN
    -- Past bookings keep pointing at the unit: archive it (out of every list, its number free again).
    DELETE FROM public.lead_unit_links WHERE unit_id = p_unit;
    DELETE FROM public.partner_unit_requests WHERE inventory_id = p_unit;
    UPDATE public.inventory_items_all SET deleted_at = now(), deleted_by = p_actor, updated_at = now() WHERE id = p_unit;
    UPDATE public.plot_map_shapes SET unit_id = NULL, linked_at = NULL, linked_by = NULL WHERE unit_id = p_unit;
    GET DIAGNOSTICS v_shapes = ROW_COUNT;
  ELSE
    SELECT count(*) INTO v_shapes FROM public.plot_map_shapes WHERE unit_id = p_unit;
    DELETE FROM public.inventory_items_all WHERE id = p_unit;  -- shapes: ON DELETE SET NULL
  END IF;
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_profile_id, action, target_type, target_id, metadata)
  VALUES (p_org, 'member', p_actor, CASE WHEN v_history THEN 'inventory.archived' ELSE 'inventory.deleted' END, 'inventory_item', p_unit::text,
    jsonb_build_object('unit_number', v_unit.unit_number, 'status', v_unit.status, 'project_id', v_unit.project_id,
                       'unlinked_map_shapes', v_shapes + v_links));
  RETURN jsonb_build_object('result', CASE WHEN v_history THEN 'archived' ELSE 'deleted' END, 'unit_number', v_unit.unit_number,
                            'unlinked_shapes', v_shapes + v_links);
END;
$$;

REVOKE ALL ON FUNCTION public.inventory_unit_delete_blocker(UUID), public.delete_inventory_unit(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inventory_unit_delete_blocker(UUID), public.delete_inventory_unit(UUID, UUID, UUID) TO service_role;

-- Deleting a whole workspace counts live and archived units together (as for leads).
DO $$
DECLARE v_def TEXT;
BEGIN
  SELECT pg_get_functiondef('public.platform_delete_organisation(uuid, text, text, uuid, boolean)'::regprocedure) INTO v_def;
  IF position('''inventory_items''' IN v_def) > 0 THEN
    v_def := replace(v_def, '''inventory_items''', '''inventory_items_all''');
    v_def := replace(v_def, 'CASE t WHEN ''leads_all'' THEN ''leads'' ELSE t END', 'CASE t WHEN ''leads_all'' THEN ''leads'' WHEN ''inventory_items_all'' THEN ''inventory_items'' ELSE t END');
    v_def := replace(v_def, 'DELETE FROM public.inventory_items WHERE org_id = p_org', 'DELETE FROM public.inventory_items_all WHERE org_id = p_org');
    EXECUTE v_def;
  END IF;
END $$;

-- Undoing a project import looks for every table that still points at its units by reading the foreign keys on the
-- units table (20260130); those keys now point at inventory_items_all, not at the view.
DO $$
DECLARE v_def TEXT;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'project_import_undo';
  IF v_def IS NOT NULL AND position('''public.inventory_items''::regclass' IN v_def) > 0 THEN
    EXECUTE replace(v_def, '''public.inventory_items''::regclass', '''public.inventory_items_all''::regclass');
  END IF;
END $$;

COMMIT;
