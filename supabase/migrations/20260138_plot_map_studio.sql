-- 20260138_plot_map_studio.sql
-- Plot map Studio (Console) — lifecycle of a live map, fixes without taking it down, and a 3D backdrop.
--   * plot_layouts.status gains 'paused' and 'archived' (+ paused_at, archived_at). Public, partner and quote links
--     already read only status = 'published', so a paused or archived map disappears from them at once and returns
--     on resume / restore with its link, prices setting and versions untouched.
--   * plot_layout_lifecycle(): the only way into or out of paused / archived (staff, server-only). Pause, resume,
--     archive (soft delete; optionally closing the workspace's removal request), restore. A trigger refuses every
--     other route, so the workspace's own publish switch cannot undo what staff did.
--   * Fix drafts: plot_map_support_tickets.version_id is the draft that fixes a live-map ticket.
--     plot_map_create_fix_draft() copies the live version (same page image, every outline and confirmed unit link)
--     into a new draft; staff may draw on it while the ticket is in progress; plot_map_publish_fix() submits,
--     QA-passes, approves and publishes it in one step (a paused map stays paused) and closes the ticket.
--     The live map stays live the whole time.
--   * plot_map_versions.backdrop_path: an optional rendered 3D / 2D backdrop shown 1:1 behind the outlines,
--     stored beside the page image; it can be set or cleared only while the version is a draft.
--   * customer_email_log accepts 'plot_map_update' (paused, resumed, archived, restored, fix published).
-- Server-only (service_role). Additive.

BEGIN;

-- ---------------------------------------------------------------- layout lifecycle
ALTER TABLE public.plot_layouts DROP CONSTRAINT IF EXISTS plot_layouts_status_check;
ALTER TABLE public.plot_layouts ADD CONSTRAINT plot_layouts_status_check CHECK (status IN ('draft', 'published', 'paused', 'archived'));
ALTER TABLE public.plot_layouts ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ;
ALTER TABLE public.plot_layouts ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
ALTER TABLE public.plot_layouts ADD COLUMN IF NOT EXISTS lifecycle_reason TEXT CHECK (lifecycle_reason IS NULL OR char_length(lifecycle_reason) <= 300);

CREATE OR REPLACE FUNCTION public.guard_plot_layout_lifecycle()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND (OLD.status IN ('paused', 'archived') OR NEW.status IN ('paused', 'archived'))
     AND COALESCE(current_setting('regrow.plot_lifecycle', true), '') <> 'on' THEN
    RAISE EXCEPTION 'plot map: a paused or archived map is changed only by the RE team (Console)' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_plot_layout_lifecycle ON public.plot_layouts;
CREATE TRIGGER trg_guard_plot_layout_lifecycle BEFORE UPDATE OF status ON public.plot_layouts
  FOR EACH ROW EXECUTE FUNCTION public.guard_plot_layout_lifecycle();
REVOKE ALL ON FUNCTION public.guard_plot_layout_lifecycle() FROM PUBLIC, anon, authenticated;

-- pause: published → paused · resume: paused → published · archive: published | paused | draft → archived
-- restore: archived → published (when it has a published version) or draft. p_ticket: an open removal request this closes.
CREATE OR REPLACE FUNCTION public.plot_layout_lifecycle(p_org UUID, p_layout UUID, p_actor UUID, p_action TEXT, p_reason TEXT, p_ticket UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE l RECORD; nxt TEXT; t RECORD; reason TEXT := NULLIF(btrim(p_reason), '');
BEGIN
  IF reason IS NOT NULL AND char_length(reason) > 300 THEN RAISE EXCEPTION 'plot map: reason too long' USING ERRCODE = 'check_violation'; END IF;
  SELECT id, project_id, status, published_version_id INTO l FROM public.plot_layouts WHERE id = p_layout AND org_id = p_org FOR UPDATE;
  IF l IS NULL THEN RAISE EXCEPTION 'plot map: not found' USING ERRCODE = 'no_data_found'; END IF;
  nxt := CASE
    WHEN p_action = 'pause'   AND l.status = 'published' THEN 'paused'
    WHEN p_action = 'resume'  AND l.status = 'paused' THEN 'published'
    WHEN p_action = 'archive' AND l.status IN ('published', 'paused', 'draft') THEN 'archived'
    WHEN p_action = 'restore' AND l.status = 'archived' THEN CASE WHEN l.published_version_id IS NOT NULL THEN 'published' ELSE 'draft' END
  END;
  IF nxt IS NULL THEN RAISE EXCEPTION 'plot map: cannot % a map that is %', p_action, l.status USING ERRCODE = 'check_violation'; END IF;

  IF p_ticket IS NOT NULL THEN
    SELECT id, kind, status INTO t FROM public.plot_map_support_tickets WHERE id = p_ticket AND org_id = p_org AND layout_id = p_layout FOR UPDATE;
    IF t IS NULL OR t.kind <> 'removal' OR p_action <> 'archive' OR t.status NOT IN ('open', 'in_progress') THEN
      RAISE EXCEPTION 'plot map: that request is not an open removal request for this map' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  PERFORM set_config('regrow.plot_lifecycle', 'on', true);
  UPDATE public.plot_layouts SET status = nxt, lifecycle_reason = reason, updated_at = now(),
         paused_at = CASE WHEN nxt = 'paused' THEN now() WHEN p_action = 'resume' THEN NULL ELSE paused_at END,
         archived_at = CASE WHEN nxt = 'archived' THEN now() WHEN p_action = 'restore' THEN NULL ELSE archived_at END
   WHERE id = p_layout;
  PERFORM set_config('regrow.plot_lifecycle', '', true);

  IF p_ticket IS NOT NULL THEN
    UPDATE public.plot_map_support_tickets SET status = 'resolved', closed_at = now(),
           staff_reply = COALESCE(reason, 'The map is archived. Ask the RE team to restore it at any time.')
     WHERE id = p_ticket;
  END IF;
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_profile_id, action, target_type, target_id, metadata)
  VALUES (p_org, 'platform', p_actor, 'plot_map.' || p_action, 'plot_layout', p_layout::text,
          jsonb_build_object('project_id', l.project_id, 'from', l.status, 'to', nxt, 'reason', reason, 'ticket_id', p_ticket));
  RETURN nxt;
END $$;
REVOKE ALL ON FUNCTION public.plot_layout_lifecycle(UUID, UUID, UUID, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plot_layout_lifecycle(UUID, UUID, UUID, TEXT, TEXT, UUID) TO service_role;

-- ---------------------------------------------------------------- backdrop
ALTER TABLE public.plot_map_versions ADD COLUMN IF NOT EXISTS backdrop_path TEXT
  CHECK (backdrop_path IS NULL OR backdrop_path ~ '^org/[0-9a-f-]{36}/project/[0-9a-f-]{36}/versions/[0-9a-f-]{36}/backdrop\.png$');

CREATE OR REPLACE FUNCTION public.guard_plot_map_version_backdrop()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.backdrop_path IS NOT NULL AND NEW.backdrop_path <> regexp_replace(NEW.image_path, 'page\.png$', 'backdrop.png') THEN
    RAISE EXCEPTION 'plot map version: the backdrop is stored beside its own page image' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.backdrop_path IS DISTINCT FROM OLD.backdrop_path AND OLD.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'plot map version: the backdrop changes only on a draft' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_plot_map_version_backdrop ON public.plot_map_versions;
CREATE TRIGGER trg_guard_plot_map_version_backdrop BEFORE INSERT OR UPDATE ON public.plot_map_versions
  FOR EACH ROW EXECUTE FUNCTION public.guard_plot_map_version_backdrop();
REVOKE ALL ON FUNCTION public.guard_plot_map_version_backdrop() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- fix drafts
ALTER TABLE public.plot_map_support_tickets ADD COLUMN IF NOT EXISTS version_id UUID REFERENCES public.plot_map_versions(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_plot_map_support_tickets_version ON public.plot_map_support_tickets (version_id) WHERE version_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.guard_plot_map_ticket_version()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.version_id IS NOT DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.version_id END) THEN RETURN NEW; END IF;
  IF NEW.version_id IS NULL THEN RETURN NEW; END IF; -- the draft was removed with its map
  IF NEW.kind = 'removal' OR NEW.status <> 'in_progress' THEN
    RAISE EXCEPTION 'plot map ticket: a fix draft belongs to an issue or update being worked on' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.plot_map_versions v WHERE v.id = NEW.version_id AND v.org_id = NEW.org_id AND v.layout_id = NEW.layout_id) THEN
    RAISE EXCEPTION 'plot map ticket: the draft belongs to another map' USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_plot_map_ticket_version ON public.plot_map_support_tickets;
CREATE TRIGGER trg_guard_plot_map_ticket_version BEFORE INSERT OR UPDATE ON public.plot_map_support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.guard_plot_map_ticket_version();
REVOKE ALL ON FUNCTION public.guard_plot_map_ticket_version() FROM PUBLIC, anon, authenticated;

-- Staff may also draw on the fix draft of a ticket they are working on.
CREATE OR REPLACE FUNCTION public.plot_map_staff_may_draw(p_project UUID, p_version UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.plot_map_staff_access_active(p_project) OR (
    (EXISTS (SELECT 1 FROM public.plot_map_setup_requests r
              WHERE r.project_id = p_project AND r.version_id = p_version AND r.status = 'processing')
     OR EXISTS (SELECT 1 FROM public.plot_map_support_tickets t
              WHERE t.project_id = p_project AND t.version_id = p_version AND t.status = 'in_progress' AND t.kind IN ('issue_report', 'map_update')))
    AND public.project_addon_state(p_project, 'plot_maps') = 'active')
$$;

-- The storage objects (page, thumbnail, backdrop) are copied by the server to the new version's paths first.
CREATE OR REPLACE FUNCTION public.plot_map_create_fix_draft(p_org UUID, p_ticket UUID, p_actor UUID, p_version UUID,
  p_image_path TEXT, p_thumb_path TEXT, p_backdrop_path TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE t RECORD; l RECORD; src RECORD;
BEGIN
  SELECT * INTO t FROM public.plot_map_support_tickets WHERE id = p_ticket AND org_id = p_org FOR UPDATE;
  IF t IS NULL THEN RAISE EXCEPTION 'plot map ticket: not found' USING ERRCODE = 'no_data_found'; END IF;
  IF t.kind = 'removal' OR t.status NOT IN ('open', 'in_progress') THEN
    RAISE EXCEPTION 'plot map ticket: a fix draft is made for an open issue or update' USING ERRCODE = 'check_violation';
  END IF;
  IF t.version_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.plot_map_versions WHERE id = t.version_id AND status IN ('draft', 'rejected', 'in_review', 'approved')) THEN
    RETURN t.version_id; -- already being fixed
  END IF;
  SELECT id, status, published_version_id INTO l FROM public.plot_layouts WHERE id = t.layout_id FOR UPDATE;
  IF l.published_version_id IS NULL OR l.status NOT IN ('published', 'paused') THEN
    RAISE EXCEPTION 'plot map ticket: this map has no live version to fix' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO src FROM public.plot_map_versions WHERE id = l.published_version_id;
  IF p_image_path <> 'org/' || p_org || '/project/' || t.project_id || '/versions/' || p_version || '/page.png'
     OR p_thumb_path <> 'org/' || p_org || '/project/' || t.project_id || '/versions/' || p_version || '/thumb.png' THEN
    RAISE EXCEPTION 'plot map ticket: copied files are not at the new version''s paths' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.plot_map_versions (id, org_id, project_id, layout_id, document_id, version_no, page, rotation, status, render_status,
         image_path, thumb_path, image_width, image_height, render, rendered_at, backdrop_path, created_by)
  VALUES (p_version, p_org, t.project_id, t.layout_id, src.document_id, public.next_plot_map_version_no(t.layout_id), src.page, src.rotation,
          'draft', 'ready', p_image_path, p_thumb_path, src.image_width, src.image_height,
          src.render || jsonb_build_object('fixOf', src.id), now(), p_backdrop_path, p_actor);
  INSERT INTO public.plot_map_shapes (org_id, project_id, version_id, label, kind, points, unit_id, linked_by, linked_at, source, created_by, updated_by)
  SELECT org_id, project_id, p_version, label, kind, points, unit_id, linked_by, linked_at, source, p_actor, p_actor
    FROM public.plot_map_shapes WHERE version_id = src.id;

  UPDATE public.plot_map_support_tickets SET status = 'in_progress', version_id = p_version WHERE id = t.id;
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_profile_id, action, target_type, target_id, metadata)
  VALUES (p_org, 'platform', p_actor, 'plot_map.fix_draft', 'plot_map_support_ticket', t.id::text,
          jsonb_build_object('project_id', t.project_id, 'layout_id', t.layout_id, 'from_version', src.id, 'version_id', p_version));
  RETURN p_version;
END $$;

CREATE OR REPLACE FUNCTION public.plot_map_publish_fix(p_org UUID, p_ticket UUID, p_actor UUID, p_reply TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE t RECORD; l RECORD; reply TEXT := NULLIF(btrim(p_reply), '');
BEGIN
  IF reply IS NOT NULL AND char_length(reply) > 1000 THEN RAISE EXCEPTION 'plot map ticket: reply too long' USING ERRCODE = 'check_violation'; END IF;
  SELECT * INTO t FROM public.plot_map_support_tickets WHERE id = p_ticket AND org_id = p_org FOR UPDATE;
  IF t IS NULL THEN RAISE EXCEPTION 'plot map ticket: not found' USING ERRCODE = 'no_data_found'; END IF;
  IF t.status <> 'in_progress' OR t.version_id IS NULL THEN
    RAISE EXCEPTION 'plot map ticket: make a fix draft first' USING ERRCODE = 'check_violation';
  END IF;
  SELECT id, status INTO l FROM public.plot_layouts WHERE id = t.layout_id FOR UPDATE;
  IF l.status NOT IN ('published', 'paused') THEN
    RAISE EXCEPTION 'plot map ticket: the map is % — restore it first', l.status USING ERRCODE = 'check_violation';
  END IF;

  PERFORM public.plot_map_version_action(p_org, t.version_id, p_actor, 'submit', 'Fix prepared by the RE team');
  PERFORM public.plot_map_version_action(p_org, t.version_id, p_actor, 'qa_pass', 'Checked by the RE team');
  PERFORM public.plot_map_version_action(p_org, t.version_id, p_actor, 'approve', 'Fix for a live-map request');
  PERFORM set_config('regrow.plot_lifecycle', 'on', true);
  PERFORM public.plot_map_version_action(p_org, t.version_id, p_actor, 'publish', NULL);
  IF l.status = 'paused' THEN UPDATE public.plot_layouts SET status = 'paused' WHERE id = l.id; END IF;
  PERFORM set_config('regrow.plot_lifecycle', '', true);

  UPDATE public.plot_map_support_tickets SET status = 'resolved', closed_at = now(),
         staff_reply = COALESCE(reply, 'Fixed. The corrected map is live.') WHERE id = t.id;
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_profile_id, action, target_type, target_id, metadata)
  VALUES (p_org, 'platform', p_actor, 'plot_map.fix_published', 'plot_map_support_ticket', t.id::text,
          jsonb_build_object('project_id', t.project_id, 'layout_id', t.layout_id, 'version_id', t.version_id));
  RETURN t.version_id;
END $$;

REVOKE ALL ON FUNCTION public.plot_map_create_fix_draft(UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.plot_map_publish_fix(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plot_map_create_fix_draft(UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.plot_map_publish_fix(UUID, UUID, UUID, TEXT) TO service_role;

ALTER TABLE public.customer_email_log DROP CONSTRAINT IF EXISTS customer_email_log_kind_check;
ALTER TABLE public.customer_email_log ADD CONSTRAINT customer_email_log_kind_check
  CHECK (kind IN ('welcome', 'trial_ending', 'trial_ended', 'invoice_issued', 'payment_received', 'payment_failed', 'workspace_state',
                  'plan_active', 'member_joined', 'daily_member', 'daily_manager', 'weekly_manager',
                  'plot_map_activated', 'plot_map_action_needed', 'plot_map_published', 'plot_map_delayed',
                  'trial_extended', 'support_reply', 'support_update', 'member_added', 'modules_changed', 'support_staff',
                  'executive_brief', 'project_update', 'plot_map_update'));

COMMIT;
