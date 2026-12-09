-- 20260139_plot_map_delete_cascade.sql
-- Fix: deleting a plot layout, or a project that has a plot map, failed with
--   "plot map shape: version belongs to another organisation or project" (and the same for map requests).
-- Cause: guard triggers ran on the rows removed or cleared by the foreign keys (ON DELETE CASCADE / SET NULL)
-- and re-checked a parent that had just been deleted in the same statement.
--   * guard_plot_map_shape: a DELETE whose version or project is already gone is a cascade — allowed.
--   * guard_plot_map_setup_request, guard_plot_map_support_ticket, guard_plot_layout: an UPDATE that only clears a
--     map/version id whose row no longer exists is the foreign key's SET NULL — allowed. Every other check is unchanged.
--     A request whose preview draft was removed this way goes back from preview_sent to processing.
-- Functions only; no data changes. Grants are kept (CREATE OR REPLACE keeps the ACL).
BEGIN;

CREATE OR REPLACE FUNCTION public.guard_plot_map_shape()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE v RECORD; r RECORD;
BEGIN
  r := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  -- Removed with its version, map or project (cascade): the parent is already gone, nothing is left to protect.
  IF TG_OP = 'DELETE' AND (NOT EXISTS (SELECT 1 FROM public.plot_map_versions WHERE id = OLD.version_id)
                           OR NOT EXISTS (SELECT 1 FROM public.projects WHERE id = OLD.project_id)) THEN
    RETURN OLD;
  END IF;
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
END $function$;

CREATE OR REPLACE FUNCTION public.guard_plot_map_setup_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE ok BOOLEAN;
BEGIN
  -- A parent map or version was deleted and the foreign key cleared its id (ON DELETE SET NULL): nothing else
  -- changed, so let it through instead of re-checking a parent that is gone.
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'layout_id' - 'version_id') = (to_jsonb(OLD) - 'layout_id' - 'version_id')
     AND (NEW.layout_id IS NOT DISTINCT FROM OLD.layout_id OR (NEW.layout_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.plot_layouts WHERE id = OLD.layout_id)))
     AND (NEW.version_id IS NOT DISTINCT FROM OLD.version_id OR (NEW.version_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.plot_map_versions WHERE id = OLD.version_id))) THEN
    -- The preview's draft went with its map: the request goes back to the RE team to prepare again.
    IF NEW.version_id IS NULL AND OLD.status = 'preview_sent' THEN NEW.status := 'processing'; END IF;
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = NEW.project_id AND org_id = NEW.org_id) THEN
    RAISE EXCEPTION 'plot map request: that project is not in this workspace' USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF NEW.layout_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.plot_layouts WHERE id = NEW.layout_id AND org_id = NEW.org_id AND project_id = NEW.project_id) THEN
    RAISE EXCEPTION 'plot map request: map belongs to another organisation or project' USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF NEW.version_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.plot_map_versions WHERE id = NEW.version_id AND org_id = NEW.org_id AND project_id = NEW.project_id) THEN
    RAISE EXCEPTION 'plot map request: version belongs to another organisation or project' USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending_review' OR NEW.version_id IS NOT NULL OR NEW.storage_path IS NULL THEN
      RAISE EXCEPTION 'plot map request: a new request starts as pending review, with its file and no version' USING ERRCODE = 'check_violation';
    END IF;
    IF public.project_addon_state(NEW.project_id, 'plot_maps') <> 'active' THEN
      RAISE EXCEPTION 'plot map request: the Interactive Plot Map add-on is not active for this project' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.org_id <> OLD.org_id OR NEW.project_id <> OLD.project_id OR NEW.file_kind <> OLD.file_kind OR NEW.file_name <> OLD.file_name
     OR NEW.file_bytes <> OLD.file_bytes OR NEW.file_sha256 <> OLD.file_sha256 OR NEW.submitted_by IS DISTINCT FROM OLD.submitted_by
     OR NEW.created_at <> OLD.created_at OR NEW.note IS DISTINCT FROM OLD.note THEN
    RAISE EXCEPTION 'plot map request: a sent request is not edited' USING ERRCODE = 'check_violation';
  END IF;
  -- The file can only be deleted (path cleared), never swapped.
  IF NEW.storage_path IS NOT NULL AND NEW.storage_path IS DISTINCT FROM OLD.storage_path THEN
    RAISE EXCEPTION 'plot map request: the file cannot be replaced' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('live', 'rejected', 'cancelled') THEN
    IF NEW.status <> OLD.status OR NEW.version_id IS DISTINCT FROM OLD.version_id OR NEW.engine_report IS DISTINCT FROM OLD.engine_report
       OR NEW.layout_id IS DISTINCT FROM OLD.layout_id OR NEW.closed_at IS DISTINCT FROM OLD.closed_at
       OR NEW.staff_message IS DISTINCT FROM OLD.staff_message OR NEW.client_message IS DISTINCT FROM OLD.client_message
       OR NEW.handled_by IS DISTINCT FROM OLD.handled_by OR NEW.decided_by IS DISTINCT FROM OLD.decided_by
       OR NEW.sent_at IS DISTINCT FROM OLD.sent_at THEN
      RAISE EXCEPTION 'plot map request: this request is closed' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.status <> OLD.status THEN
    ok := CASE OLD.status
      WHEN 'pending_review' THEN NEW.status IN ('processing', 'rejected', 'cancelled')
      WHEN 'processing'     THEN NEW.status IN ('preview_sent', 'rejected', 'cancelled')
      WHEN 'preview_sent'   THEN NEW.status IN ('pending_review', 'processing', 'live', 'cancelled', 'rejected')
      ELSE false END;
    IF NOT ok THEN RAISE EXCEPTION 'plot map request: cannot go from % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation'; END IF;
  END IF;
  -- Only a published version makes a request live (plot_map_request_go_live publishes first).
  IF NEW.status = 'live' AND OLD.status <> 'live'
     AND NOT EXISTS (SELECT 1 FROM public.plot_map_versions WHERE id = NEW.version_id AND status = 'published') THEN
    RAISE EXCEPTION 'plot map request: only a published preview goes live' USING ERRCODE = 'check_violation';
  END IF;
  -- A preview is a draft of this project's map, ready to show.
  IF NEW.status = 'preview_sent' AND OLD.status <> 'preview_sent'
     AND NOT EXISTS (SELECT 1 FROM public.plot_map_versions WHERE id = NEW.version_id AND status IN ('draft', 'rejected') AND render_status = 'ready') THEN
    RAISE EXCEPTION 'plot map request: the preview must be a ready draft' USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.guard_plot_map_support_ticket()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE ok BOOLEAN;
BEGIN
  -- A parent map or version was deleted and the foreign key cleared its id (ON DELETE SET NULL): nothing else
  -- changed, so let it through instead of re-checking a parent that is gone.
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'version_id') = (to_jsonb(OLD) - 'version_id')
     AND (NEW.version_id IS NOT DISTINCT FROM OLD.version_id OR (NEW.version_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.plot_map_versions WHERE id = OLD.version_id))) THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.plot_layouts WHERE id = NEW.layout_id AND org_id = NEW.org_id AND project_id = NEW.project_id) THEN
    RAISE EXCEPTION 'plot map ticket: map belongs to another organisation or project' USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'open' OR NEW.staff_reply IS NOT NULL OR NEW.handled_by IS NOT NULL THEN
      RAISE EXCEPTION 'plot map ticket: a new ticket starts open' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.org_id <> OLD.org_id OR NEW.project_id <> OLD.project_id OR NEW.layout_id <> OLD.layout_id OR NEW.kind <> OLD.kind
     OR NEW.message <> OLD.message OR NEW.raised_by IS DISTINCT FROM OLD.raised_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'plot map ticket: a sent ticket is not edited' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('resolved', 'declined') THEN
    RAISE EXCEPTION 'plot map ticket: this ticket is closed' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status <> OLD.status THEN
    ok := CASE OLD.status WHEN 'open' THEN NEW.status IN ('in_progress', 'resolved', 'declined')
                          WHEN 'in_progress' THEN NEW.status IN ('resolved', 'declined') ELSE false END;
    IF NOT ok THEN RAISE EXCEPTION 'plot map ticket: cannot go from % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation'; END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.guard_plot_layout()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  -- A parent map or version was deleted and the foreign key cleared its id (ON DELETE SET NULL): nothing else
  -- changed, so let it through instead of re-checking a parent that is gone.
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'published_version_id') = (to_jsonb(OLD) - 'published_version_id')
     AND (NEW.published_version_id IS NOT DISTINCT FROM OLD.published_version_id OR (NEW.published_version_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.plot_map_versions WHERE id = OLD.published_version_id))) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.org_id <> OLD.org_id OR NEW.project_id <> OLD.project_id) THEN
    RAISE EXCEPTION 'plot layout: organisation and project cannot change';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = NEW.project_id AND org_id = NEW.org_id) THEN
    RAISE EXCEPTION 'plot layout: project belongs to another organisation';
  END IF;
  IF (TG_OP = 'INSERT'
      OR NEW.geometry IS DISTINCT FROM OLD.geometry OR NEW.view_box IS DISTINCT FROM OLD.view_box
      OR NEW.name IS DISTINCT FROM OLD.name OR NEW.show_prices IS DISTINCT FROM OLD.show_prices
      OR NEW.share_token IS DISTINCT FROM OLD.share_token
      OR (NEW.status = 'published' AND OLD.status IS DISTINCT FROM 'published')
      OR (NEW.share_enabled AND NOT OLD.share_enabled))
     AND public.project_addon_state(NEW.project_id, 'plot_maps') <> 'active' THEN
    RAISE EXCEPTION 'plot layout: the Interactive Plot Map add-on is not active for this project' USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $function$;

COMMIT;
