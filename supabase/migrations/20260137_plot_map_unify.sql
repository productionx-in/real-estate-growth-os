-- 20260137_plot_map_unify.sql
-- Plot map, one source of truth (PR 2a). Additive; every existing layout, version, shape and link is kept as it is.
--   * plot_map_live_links(layouts[]) — the one answer to "which plot is which unit" on a live map: the shapes of the
--     layout's published version (20260083) when it has one, otherwise the uploaded SVG's links (20260072). Every
--     server reader (public enquiry, Console usage, live maps) goes through it, so a map built from a document and a
--     map drawn as SVG behave the same. SECURITY INVOKER and service-role only: buyers, partners and members never
--     query it (or the base tables) — public and partner pages read through the server, which scopes by token.
--   * plot_map_setup_requests: a DWG may be sent (stored for Production X, who work from a DXF/PDF export of it), and
--     the sender says which phase / tower / floors the file covers. Those fields never change once sent.
--   * plot_map_support_tickets — after a map is live, the workspace asks Production X for help without unpublishing it:
--     'issue_report' (a plot is placed wrong; priority), 'map_update' (a new drawing / revision) or 'removal' (take the
--     map down; staff archive it reversibly). Server-only (RLS on, no client privileges), one open ticket per kind per
--     map, the text is the workspace's own words, and nothing in it is unit, price or buyer data.

BEGIN;

CREATE OR REPLACE FUNCTION public.plot_map_live_links(p_layouts UUID[])
RETURNS TABLE (layout_id UUID, label TEXT, unit_id UUID)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT l.id, s.label, s.unit_id
    FROM public.plot_layouts l
    JOIN public.plot_map_shapes s ON s.version_id = l.published_version_id AND s.org_id = l.org_id
   WHERE l.id = ANY (p_layouts) AND l.published_version_id IS NOT NULL AND s.unit_id IS NOT NULL
  UNION ALL
  SELECT k.layout_id, k.shape_key, k.unit_id
    FROM public.plot_layout_links k
    JOIN public.plot_layouts l ON l.id = k.layout_id AND l.org_id = k.org_id
   WHERE k.layout_id = ANY (p_layouts) AND l.published_version_id IS NULL
$$;
REVOKE ALL ON FUNCTION public.plot_map_live_links(UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plot_map_live_links(UUID[]) TO service_role;

-- DWG is accepted and kept (Production X convert it); the engine reads DXF / PDF / SVG / PNG / JPG.
ALTER TABLE public.plot_map_setup_requests DROP CONSTRAINT IF EXISTS plot_map_setup_requests_file_kind_check;
ALTER TABLE public.plot_map_setup_requests ADD CONSTRAINT plot_map_setup_requests_file_kind_check
  CHECK (file_kind IN ('dxf', 'dwg', 'pdf', 'svg', 'png', 'jpeg'));

ALTER TABLE public.plot_map_setup_requests ADD COLUMN IF NOT EXISTS phase_name TEXT CHECK (phase_name IS NULL OR char_length(btrim(phase_name)) BETWEEN 1 AND 80);
ALTER TABLE public.plot_map_setup_requests ADD COLUMN IF NOT EXISTS tower_name TEXT CHECK (tower_name IS NULL OR char_length(btrim(tower_name)) BETWEEN 1 AND 80);
ALTER TABLE public.plot_map_setup_requests ADD COLUMN IF NOT EXISTS floor_info TEXT CHECK (floor_info IS NULL OR char_length(btrim(floor_info)) BETWEEN 1 AND 80);

CREATE OR REPLACE FUNCTION public.guard_plot_map_request_scope()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.phase_name IS DISTINCT FROM OLD.phase_name OR NEW.tower_name IS DISTINCT FROM OLD.tower_name OR NEW.floor_info IS DISTINCT FROM OLD.floor_info THEN
    RAISE EXCEPTION 'plot map request: a sent request is not edited' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_plot_map_request_scope ON public.plot_map_setup_requests;
CREATE TRIGGER trg_guard_plot_map_request_scope BEFORE UPDATE ON public.plot_map_setup_requests
  FOR EACH ROW EXECUTE FUNCTION public.guard_plot_map_request_scope();
REVOKE ALL ON FUNCTION public.guard_plot_map_request_scope() FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.plot_map_support_tickets (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  project_id   UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  layout_id    UUID NOT NULL REFERENCES public.plot_layouts(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('issue_report', 'map_update', 'removal')),
  priority     TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'high')),
  message      TEXT NOT NULL CHECK (char_length(btrim(message)) BETWEEN 3 AND 1000),
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'declined')),
  staff_reply  TEXT CHECK (staff_reply IS NULL OR char_length(staff_reply) <= 1000),
  raised_by    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  handled_by   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at    TIMESTAMPTZ,
  CHECK ((status IN ('resolved', 'declined')) = (closed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plot_map_support_tickets_open ON public.plot_map_support_tickets (layout_id, kind)
  WHERE status IN ('open', 'in_progress');
CREATE INDEX IF NOT EXISTS idx_plot_map_support_tickets_org ON public.plot_map_support_tickets (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_plot_map_support_tickets_queue ON public.plot_map_support_tickets (status, priority, created_at);
CREATE INDEX IF NOT EXISTS idx_plot_map_support_tickets_layout ON public.plot_map_support_tickets (layout_id);
CREATE INDEX IF NOT EXISTS idx_plot_map_support_tickets_raised_by ON public.plot_map_support_tickets (raised_by);
CREATE INDEX IF NOT EXISTS idx_plot_map_support_tickets_handled_by ON public.plot_map_support_tickets (handled_by);

CREATE OR REPLACE FUNCTION public.guard_plot_map_support_ticket()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE ok BOOLEAN;
BEGIN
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
END $$;
DROP TRIGGER IF EXISTS trg_guard_plot_map_support_ticket ON public.plot_map_support_tickets;
CREATE TRIGGER trg_guard_plot_map_support_ticket BEFORE INSERT OR UPDATE ON public.plot_map_support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.guard_plot_map_support_ticket();
REVOKE ALL ON FUNCTION public.guard_plot_map_support_ticket() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.plot_map_support_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.plot_map_support_tickets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.plot_map_support_tickets TO service_role;

COMMIT;
