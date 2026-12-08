-- 20260131_plot_map_setup_requests.sql
-- Interactive Plot Map: managed set-up. The workspace sends its layout file (DXF, PDF, SVG, PNG or JPG) as a set-up
-- request; Production X runs Rio's background engine (₹0, no AI: closed outlines + plot numbers from DXF / vector PDF
-- / SVG), refines the draft in the existing editor and sends a preview; the workspace's owner or admin approves it
-- and it goes live through the existing review steps. Rio never publishes, links a unit, or touches prices/bookings.
--   * storage bucket plot-map-requests — private; the file of an open request, deleted when the request closes.
--   * plot_map_setup_requests — one row per request:
--       pending_review → processing (engine run / staff drawing) → preview_sent → live
--       pending_review / processing / preview_sent → rejected (returned with a reason) or cancelled (by the workspace)
--       preview_sent → pending_review (the workspace asks for changes) or → processing (staff take the preview back)
--     One open request per project. The file, the project and the sender never change; a closed request stays closed;
--     'live' needs the request's version to be published (only plot_map_request_go_live() gets it there).
--   * plot_map_shapes.source gains 'auto_trace' (outlines the engine found).
--   * plot_map_staff_may_draw(project, version): staff may save outlines on a version when the workspace allowed
--     drawing (20260085) OR it is the version of that project's open request being prepared ('processing'). The
--     second path is the customer-initiated exception in docs/security/RLS_AUDIT.md: only that request's draft, only
--     while it is open; staff still never link units (save_plot_map_shapes_as_staff drops every link they send).
--   * plot_map_request_go_live(org, request, actor, links): the workspace's owner/admin approves the preview — the
--     unit links they confirmed are applied (only to plots with none), then submit → QA pass → approve → publish
--     run through plot_map_version_action() in the same transaction, the request becomes 'live' and the step is
--     written to the workspace's audit log.
-- Server-only (RLS on, no client privileges). Additive.

BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('plot-map-requests', 'plot-map-requests', false, 26214400)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.plot_map_setup_requests (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  project_id     UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  layout_id      UUID REFERENCES public.plot_layouts(id) ON DELETE SET NULL,
  file_kind      TEXT NOT NULL CHECK (file_kind IN ('dxf', 'pdf', 'svg', 'png', 'jpeg')),
  file_name      TEXT NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 200),
  file_bytes     BIGINT NOT NULL CHECK (file_bytes > 0 AND file_bytes <= 26214400),
  file_sha256    TEXT NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  storage_path   TEXT UNIQUE CHECK (storage_path IS NULL OR storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'),
  note           TEXT CHECK (note IS NULL OR char_length(note) <= 1000),
  status         TEXT NOT NULL DEFAULT 'pending_review'
                 CHECK (status IN ('pending_review', 'processing', 'preview_sent', 'live', 'rejected', 'cancelled')),
  version_id     UUID REFERENCES public.plot_map_versions(id) ON DELETE SET NULL,
  -- Counts and flagged plot numbers from the engine (never unit or inventory data).
  engine_report  JSONB CHECK (engine_report IS NULL OR (jsonb_typeof(engine_report) = 'object' AND octet_length(engine_report::text) <= 20000)),
  staff_message  TEXT CHECK (staff_message IS NULL OR char_length(staff_message) <= 1000),
  client_message TEXT CHECK (client_message IS NULL OR char_length(client_message) <= 1000),
  submitted_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  handled_by     UUID REFERENCES auth.users(id) ON DELETE SET NULL,             -- the staff member, not a member
  decided_by     UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at        TIMESTAMPTZ,
  closed_at      TIMESTAMPTZ,
  CHECK (status <> 'preview_sent' OR (version_id IS NOT NULL AND sent_at IS NOT NULL)),
  CHECK ((status IN ('live', 'rejected', 'cancelled')) = (closed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plot_map_setup_requests_open ON public.plot_map_setup_requests (project_id)
  WHERE status IN ('pending_review', 'processing', 'preview_sent');
CREATE INDEX IF NOT EXISTS idx_plot_map_setup_requests_org ON public.plot_map_setup_requests (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_plot_map_setup_requests_queue ON public.plot_map_setup_requests (status, created_at);
CREATE INDEX IF NOT EXISTS idx_plot_map_setup_requests_layout ON public.plot_map_setup_requests (layout_id);
CREATE INDEX IF NOT EXISTS idx_plot_map_setup_requests_version ON public.plot_map_setup_requests (version_id);
CREATE INDEX IF NOT EXISTS idx_plot_map_setup_requests_submitted_by ON public.plot_map_setup_requests (submitted_by);
CREATE INDEX IF NOT EXISTS idx_plot_map_setup_requests_handled_by ON public.plot_map_setup_requests (handled_by);
CREATE INDEX IF NOT EXISTS idx_plot_map_setup_requests_decided_by ON public.plot_map_setup_requests (decided_by);

CREATE OR REPLACE FUNCTION public.guard_plot_map_setup_request()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE ok BOOLEAN;
BEGIN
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
END $$;
DROP TRIGGER IF EXISTS trg_guard_plot_map_setup_request ON public.plot_map_setup_requests;
CREATE TRIGGER trg_guard_plot_map_setup_request BEFORE INSERT OR UPDATE ON public.plot_map_setup_requests
  FOR EACH ROW EXECUTE FUNCTION public.guard_plot_map_setup_request();

-- Engine outlines are recorded as such.
ALTER TABLE public.plot_map_shapes DROP CONSTRAINT IF EXISTS plot_map_shapes_source_check;
ALTER TABLE public.plot_map_shapes ADD CONSTRAINT plot_map_shapes_source_check CHECK (source IN ('manual', 'svg_import', 'ocr', 'auto_trace'));

-- Staff may draw on a version: the workspace's drawing permission (20260085), or the open request being prepared.
CREATE OR REPLACE FUNCTION public.plot_map_staff_may_draw(p_project UUID, p_version UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.plot_map_staff_access_active(p_project) OR (
    EXISTS (SELECT 1 FROM public.plot_map_setup_requests r
             WHERE r.project_id = p_project AND r.version_id = p_version AND r.status = 'processing')
    AND public.project_addon_state(p_project, 'plot_maps') = 'active')
$$;

CREATE OR REPLACE FUNCTION public.save_plot_map_shapes_as_staff(p_org UUID, p_version UUID, p_actor UUID, p_shapes JSONB)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v RECORD; links JSONB; safe JSONB;
BEGIN
  SELECT id, project_id INTO v FROM public.plot_map_versions WHERE id = p_version AND org_id = p_org;
  IF v IS NULL THEN RAISE EXCEPTION 'plot map version not found'; END IF;
  IF NOT public.plot_map_staff_may_draw(v.project_id, p_version) THEN
    RAISE EXCEPTION 'plot map staff access: the workspace has not allowed REGrow to draw on this project';
  END IF;
  IF jsonb_typeof(p_shapes) <> 'array' THEN RAISE EXCEPTION 'plot map shapes: invalid list'; END IF;
  -- The links the customer confirmed, by shape id. Anything the caller sends as unit_id is ignored. A link is kept
  -- only while the plot keeps its number; renumbering a linked plot drops the link for the customer to confirm again.
  SELECT COALESCE(jsonb_object_agg(id::text, jsonb_build_object('unit', unit_id, 'label', lower(label))), '{}'::jsonb) INTO links
    FROM public.plot_map_shapes WHERE version_id = p_version AND unit_id IS NOT NULL;
  SELECT COALESCE(jsonb_agg((e - 'unit_id') || jsonb_build_object('unit_id',
           CASE WHEN links -> (e->>'id') ->> 'label' = lower(btrim(e->>'label')) THEN links -> (e->>'id') -> 'unit' END)), '[]'::jsonb) INTO safe
    FROM jsonb_array_elements(p_shapes) e;
  RETURN public.save_plot_map_shapes(p_org, p_version, p_actor, safe);
END $$;

CREATE OR REPLACE FUNCTION public.plot_map_request_go_live(p_org UUID, p_request UUID, p_actor UUID, p_links JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r RECORD; e JSONB; n INTEGER := 0; k INTEGER; v_label TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.org_id = p_org AND m.profile_id = p_actor AND m.status = 'active'
                 AND m.role::text IN ('owner', 'admin')) THEN
    RAISE EXCEPTION 'plot map request: only owners and admins approve a map' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO r FROM public.plot_map_setup_requests WHERE id = p_request AND org_id = p_org FOR UPDATE;
  IF r IS NULL THEN RAISE EXCEPTION 'plot map request: not found' USING ERRCODE = 'no_data_found'; END IF;
  IF r.status <> 'preview_sent' THEN RAISE EXCEPTION 'plot map request: only a preview waiting for you can go live (this one is %)', r.status USING ERRCODE = 'check_violation'; END IF;
  IF p_links IS NOT NULL AND (jsonb_typeof(p_links) <> 'array' OR jsonb_array_length(p_links) > 2000) THEN
    RAISE EXCEPTION 'plot map request: invalid links' USING ERRCODE = 'check_violation';
  END IF;

  -- The links the approver confirmed; a plot already linked keeps its link. The shape guard checks each unit is
  -- this project's, and the unique index that a unit is on one plot only.
  FOR e IN SELECT * FROM jsonb_array_elements(COALESCE(p_links, '[]'::jsonb)) LOOP
    IF NOT (e->>'shape_id' ~ '^[0-9a-f-]{36}$' AND e->>'unit_id' ~ '^[0-9a-f-]{36}$') THEN
      RAISE EXCEPTION 'plot map request: invalid link' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE public.plot_map_shapes SET unit_id = (e->>'unit_id')::uuid, linked_by = p_actor, linked_at = now(), updated_by = p_actor
     WHERE id = (e->>'shape_id')::uuid AND version_id = r.version_id AND org_id = p_org AND unit_id IS NULL;
    GET DIAGNOSTICS k = ROW_COUNT;
    n := n + k;
  END LOOP;

  PERFORM public.plot_map_version_action(p_org, r.version_id, NULL, 'submit', 'Prepared by Production X');
  PERFORM public.plot_map_version_action(p_org, r.version_id, NULL, 'qa_pass', 'Checked by Production X before the preview was sent');
  PERFORM public.plot_map_version_action(p_org, r.version_id, p_actor, 'approve', 'Approved from the preview');
  PERFORM public.plot_map_version_action(p_org, r.version_id, p_actor, 'publish', NULL);

  UPDATE public.plot_map_setup_requests SET status = 'live', decided_by = p_actor, closed_at = now() WHERE id = r.id;
  SELECT nullif(p.full_name, '') INTO v_label FROM public.profiles p WHERE p.id = p_actor;
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_profile_id, actor_label, action, target_type, target_id, metadata)
  VALUES (p_org, 'member', p_actor, v_label, 'plot_map.request_live', 'plot_map_setup_request', r.id::text,
          jsonb_build_object('project_id', r.project_id, 'version_id', r.version_id, 'links_confirmed', n));
  RETURN jsonb_build_object('version_id', r.version_id, 'linked', n);
END $$;

REVOKE ALL ON FUNCTION public.guard_plot_map_setup_request() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.plot_map_staff_may_draw(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_plot_map_shapes_as_staff(UUID, UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.plot_map_request_go_live(UUID, UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plot_map_staff_may_draw(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_plot_map_shapes_as_staff(UUID, UUID, UUID, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.plot_map_request_go_live(UUID, UUID, UUID, JSONB) TO service_role;

ALTER TABLE public.plot_map_setup_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.plot_map_setup_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.plot_map_setup_requests TO service_role;

COMMIT;
