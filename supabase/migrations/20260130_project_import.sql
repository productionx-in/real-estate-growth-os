-- 20260130_project_import.sql — Import inventory: project & inventory importer (docs/product/PROJECT_IMPORT.md). Additive only.
--
--   • project_import_extractions — a 24-hour cache of drafts read from an uploaded file, keyed by the file's SHA-256,
--     and the count behind the 20-AI-reads-per-workspace-per-day limit. Holds the extracted draft (project facts and
--     unit rows), never the file. Rows older than 24 hours are removed whenever a new extraction is stored.
--   • project_import_batches — one row per confirmed import: who, what file type, which project, how many units,
--     whether the project was created by the import. Units carry the batch id in inventory_items.import_reference_id.
--   • project_import_aliases — per workspace, learned column titles and abbreviations ("E/F" → facing East,
--     "HMDA LP No." → approval number) saved from confirmed imports so the local parser reads the next file better.
--     Titles and short values only; never unit, price or buyer data. Never shared between workspaces.
--   • project_import_requests — setup requests: a PDF brochure / rate card or a layout / price-sheet picture the
--     workspace sends to Production X (no AI runs when it is sent). Staff run the reader from Console → Import
--     requests, send the draft back, and the workspace reviews and confirms it. CSV / Excel stay self-serve (no AI).
--     Staff see only the sent file and its draft, only while the request is open; the file is deleted when it closes.
--   • project_import_commit(...) — creates the project (optional) and all units in one transaction, writes the batch
--     and the workspace audit entry. Any invalid row, duplicate unit code or plan limit cancels everything. Sheets
--     commit directly; a PDF / picture only through a request that is ready for the workspace (closed in the same
--     transaction).
--   • project_import_undo(...) — within 7 days, removes the batch's units (and the project if the import created it),
--     refused once any unit's status has changed since the import (held, booked, sold…) or it is linked to anything else (a lead, booking, visit, map shape…).
--
--   • storage bucket project-import-tmp — private hand-over area so files up to 15 MB can reach the server (request
--     bodies are capped at 4.5 MB on the host). The browser puts the file there with a one-time signed URL; the server
--     downloads it and deletes it straight away, before reading it. Left-overs older than an hour are swept.
--   • storage bucket project-import-requests — private; the file of an open setup request, deleted when it closes.
--
-- All four tables and both functions are server-only (service role): the API routes check the caller is an owner,
-- admin or manager of the workspace first, and the functions check it again.

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('project-import-tmp', 'project-import-tmp', false, 15728640),
       ('project-import-requests', 'project-import-requests', false, 15728640)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.project_import_extractions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  file_sha256  TEXT NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  file_kind    TEXT NOT NULL CHECK (file_kind IN ('pdf', 'png', 'jpeg', 'csv', 'xlsx')),
  source       TEXT NOT NULL CHECK (source IN ('ai', 'local', 'sheet')),
  provider     TEXT CHECK (provider IS NULL OR char_length(provider) <= 40),
  draft        JSONB NOT NULL,
  created_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_project_import_extractions_org ON public.project_import_extractions (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_import_extractions_hash ON public.project_import_extractions (org_id, file_sha256, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_import_extractions_created_by ON public.project_import_extractions (created_by);

CREATE TABLE IF NOT EXISTS public.project_import_batches (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  project_id       UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  created_project  BOOLEAN NOT NULL DEFAULT false,
  actor_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  file_kind        TEXT NOT NULL CHECK (file_kind IN ('pdf', 'png', 'jpeg', 'csv', 'xlsx')),
  file_sha256      TEXT CHECK (file_sha256 IS NULL OR file_sha256 ~ '^[0-9a-f]{64}$'),
  source           TEXT NOT NULL CHECK (source IN ('ai', 'local', 'sheet')),
  unit_count       INTEGER NOT NULL CHECK (unit_count >= 0),
  -- Each unit's status as imported ({unit id: status}); undo is refused only when a status has changed since.
  unit_statuses    JSONB NOT NULL DEFAULT '{}'::jsonb,
  status           TEXT NOT NULL DEFAULT 'committed' CHECK (status IN ('committed', 'undone')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  undone_at        TIMESTAMPTZ,
  undone_by        UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_project_import_batches_org ON public.project_import_batches (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_import_batches_project ON public.project_import_batches (project_id);
CREATE INDEX IF NOT EXISTS idx_project_import_batches_actor ON public.project_import_batches (actor_profile_id);
CREATE INDEX IF NOT EXISTS idx_project_import_batches_undone_by ON public.project_import_batches (undone_by);

CREATE TABLE IF NOT EXISTS public.project_import_aliases (
  org_id      UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('column', 'facing', 'area_unit', 'status')),
  alias_key   TEXT NOT NULL CHECK (char_length(alias_key) BETWEEN 1 AND 60),
  value       TEXT NOT NULL CHECK (char_length(value) BETWEEN 1 AND 40),
  updated_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, kind, alias_key)
);
CREATE INDEX IF NOT EXISTS idx_project_import_aliases_updated_by ON public.project_import_aliases (updated_by);

-- Setup requests: a PDF or picture the workspace sends to Production X. Nothing is read by AI when it is sent; staff
-- run the reader from the console, send the draft back, and the workspace reviews and confirms it (commit, below).
CREATE TABLE IF NOT EXISTS public.project_import_requests (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  project_id     UUID REFERENCES public.projects(id) ON DELETE CASCADE,          -- NULL: a new project
  file_kind      TEXT NOT NULL CHECK (file_kind IN ('pdf', 'png', 'jpeg')),
  file_name      TEXT NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 255),
  file_bytes     INTEGER NOT NULL CHECK (file_bytes > 0 AND file_bytes <= 15728640),
  file_sha256    TEXT NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  storage_path   TEXT CHECK (storage_path IS NULL OR char_length(storage_path) <= 200), -- NULL once the file is deleted
  note           TEXT CHECK (note IS NULL OR char_length(note) <= 1000),
  status         TEXT NOT NULL DEFAULT 'pending_review'
                 CHECK (status IN ('pending_review', 'processing', 'ready_for_client', 'imported', 'rejected', 'cancelled')),
  draft          JSONB,
  draft_source   TEXT CHECK (draft_source IS NULL OR draft_source IN ('ai', 'local')),
  provider       TEXT CHECK (provider IS NULL OR char_length(provider) <= 40),
  staff_message  TEXT CHECK (staff_message IS NULL OR char_length(staff_message) <= 1000),
  submitted_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  handled_by     UUID REFERENCES auth.users(id) ON DELETE SET NULL,            -- the staff member, not a member
  batch_id       UUID REFERENCES public.project_import_batches(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at        TIMESTAMPTZ,
  closed_at      TIMESTAMPTZ,
  CHECK (status <> 'ready_for_client' OR (draft IS NOT NULL AND draft_source IS NOT NULL))
);
-- One open request per existing project.
CREATE UNIQUE INDEX IF NOT EXISTS uq_project_import_requests_open_project ON public.project_import_requests (project_id)
  WHERE project_id IS NOT NULL AND status IN ('pending_review', 'processing', 'ready_for_client');
CREATE INDEX IF NOT EXISTS idx_project_import_requests_org ON public.project_import_requests (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_import_requests_queue ON public.project_import_requests (status, created_at);
CREATE INDEX IF NOT EXISTS idx_project_import_requests_submitted_by ON public.project_import_requests (submitted_by);
CREATE INDEX IF NOT EXISTS idx_project_import_requests_handled_by ON public.project_import_requests (handled_by);
CREATE INDEX IF NOT EXISTS idx_project_import_requests_batch ON public.project_import_requests (batch_id);

-- The project must be the workspace's own; at most 3 open new-project requests per workspace; the file and the
-- workspace never change after the request is sent.
CREATE OR REPLACE FUNCTION public.guard_project_import_request()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.project_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.projects WHERE id = NEW.project_id AND org_id = NEW.org_id) THEN
    RAISE EXCEPTION 'project import: that project is not in this workspace' USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending_review' THEN RAISE EXCEPTION 'project import: a new request starts as pending review' USING ERRCODE = 'check_violation'; END IF;
    IF NEW.project_id IS NULL AND (SELECT count(*) FROM public.project_import_requests r WHERE r.org_id = NEW.org_id AND r.project_id IS NULL
          AND r.status IN ('pending_review', 'processing', 'ready_for_client')) >= 3 THEN
      RAISE EXCEPTION 'project import: you already have 3 new-project requests in progress — wait for one to finish' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF NEW.org_id <> OLD.org_id OR NEW.project_id IS DISTINCT FROM OLD.project_id OR NEW.file_kind <> OLD.file_kind
       OR NEW.file_sha256 <> OLD.file_sha256 OR NEW.submitted_by IS DISTINCT FROM OLD.submitted_by OR NEW.created_at <> OLD.created_at THEN
      RAISE EXCEPTION 'project import: a sent request is not edited' USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.status IN ('imported', 'rejected', 'cancelled') AND NEW.status <> OLD.status THEN
      RAISE EXCEPTION 'project import: this request is closed' USING ERRCODE = 'check_violation';
    END IF;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_project_import_request ON public.project_import_requests;
CREATE TRIGGER trg_guard_project_import_request BEFORE INSERT OR UPDATE ON public.project_import_requests
  FOR EACH ROW EXECUTE FUNCTION public.guard_project_import_request();

ALTER TABLE public.project_import_extractions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_import_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_import_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.project_import_extractions, public.project_import_batches, public.project_import_aliases, public.project_import_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.project_import_extractions, public.project_import_batches, public.project_import_aliases, public.project_import_requests TO service_role;
REVOKE ALL ON FUNCTION public.guard_project_import_request() FROM PUBLIC, anon, authenticated;

-- The caller must be an active owner, admin or manager of the workspace (checked again here, after the route).
CREATE OR REPLACE FUNCTION public.project_import_assert_role(p_org UUID, p_actor UUID)
RETURNS VOID LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.org_id = p_org AND m.profile_id = p_actor AND m.status = 'active'
                 AND m.role::text IN ('owner', 'admin', 'manager')) THEN
    RAISE EXCEPTION 'project import: only owners, admins and managers can import projects and inventory' USING ERRCODE = 'insufficient_privilege';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_import_commit(p_org UUID, p_actor UUID, p_payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_mode     TEXT := p_payload ->> 'mode';
  v_project  UUID;
  v_category project_category;
  v_created  BOOLEAN := false;
  v_batch    UUID := gen_random_uuid();
  v_units    JSONB := COALESCE(p_payload -> 'units', '[]'::jsonb);
  v_count    INTEGER := jsonb_array_length(COALESCE(p_payload -> 'units', '[]'::jsonb));
  v_p        JSONB := p_payload -> 'project';
  v_slug     TEXT;
  v_dupe     TEXT;
  v_label    TEXT;
  v_request  public.project_import_requests%ROWTYPE;
  v_kind     TEXT := p_payload ->> 'file_kind';
  v_source   TEXT := p_payload ->> 'source';
BEGIN
  PERFORM public.project_import_assert_role(p_org, p_actor);
  -- A draft Production X prepared from a setup request: only while it waits for the workspace, only for its project.
  IF nullif(p_payload ->> 'request_id', '') IS NOT NULL THEN
    SELECT * INTO v_request FROM public.project_import_requests WHERE id = (p_payload ->> 'request_id')::uuid AND org_id = p_org FOR UPDATE;
    IF NOT FOUND OR v_request.status <> 'ready_for_client' THEN
      RAISE EXCEPTION 'project import: this setup request is not ready to import' USING ERRCODE = 'check_violation';
    END IF;
    IF v_request.project_id IS NOT NULL AND (v_mode <> 'existing' OR (p_payload ->> 'project_id')::uuid IS DISTINCT FROM v_request.project_id) THEN
      RAISE EXCEPTION 'project import: this setup request is for another project' USING ERRCODE = 'check_violation';
    END IF;
    v_kind := v_request.file_kind; v_source := v_request.draft_source;
  ELSIF v_source IS DISTINCT FROM 'sheet' OR v_kind NOT IN ('csv', 'xlsx') THEN
    -- PDFs and pictures come only through a setup request.
    RAISE EXCEPTION 'project import: PDFs and pictures are imported through a setup request' USING ERRCODE = 'check_violation';
  END IF;
  IF v_count = 0 THEN RAISE EXCEPTION 'project import: there are no units to import' USING ERRCODE = 'check_violation'; END IF;
  IF v_count > 5000 THEN RAISE EXCEPTION 'project import: at most 5,000 units per import' USING ERRCODE = 'check_violation'; END IF;

  -- Unit codes: present and unique within the file.
  SELECT u ->> 'unit_number' INTO v_dupe FROM jsonb_array_elements(v_units) u
   WHERE coalesce(btrim(u ->> 'unit_number'), '') = '' LIMIT 1;
  IF FOUND THEN RAISE EXCEPTION 'project import: every unit needs a unit or plot number' USING ERRCODE = 'check_violation'; END IF;
  SELECT lower(btrim(u ->> 'unit_number')) INTO v_dupe FROM jsonb_array_elements(v_units) u
   GROUP BY 1 HAVING count(*) > 1 LIMIT 1;
  IF FOUND THEN RAISE EXCEPTION 'project import: unit % appears more than once', v_dupe USING ERRCODE = 'unique_violation'; END IF;

  IF v_mode = 'existing' THEN
    SELECT id, category INTO v_project, v_category FROM public.projects WHERE id = (p_payload ->> 'project_id')::uuid AND org_id = p_org;
    IF v_project IS NULL THEN RAISE EXCEPTION 'project import: that project is not in this workspace' USING ERRCODE = 'foreign_key_violation'; END IF;
    SELECT i.unit_number INTO v_dupe FROM public.inventory_items i
      JOIN jsonb_array_elements(v_units) u ON lower(btrim(u ->> 'unit_number')) = lower(i.unit_number)
     WHERE i.project_id = v_project LIMIT 1;
    IF FOUND THEN RAISE EXCEPTION 'project import: unit % is already in this project', v_dupe USING ERRCODE = 'unique_violation'; END IF;
  ELSIF v_mode = 'new' THEN
    IF coalesce(btrim(v_p ->> 'name'), '') = '' THEN RAISE EXCEPTION 'project import: the project needs a name' USING ERRCODE = 'check_violation'; END IF;
    v_category := (v_p ->> 'category')::project_category;
    v_slug := trim(both '-' from regexp_replace(lower(btrim(v_p ->> 'name')), '[^a-z0-9]+', '-', 'g'));
    IF v_slug = '' THEN v_slug := 'project'; END IF;
    v_slug := left(v_slug, 60);
    IF EXISTS (SELECT 1 FROM public.projects WHERE org_id = p_org AND slug = v_slug) THEN
      v_slug := left(v_slug, 54) || '-' || substr(replace(v_batch::text, '-', ''), 1, 5);
    END IF;
    INSERT INTO public.projects (org_id, name, slug, code, type, category, status, location, city, description, rera_number, approval_authority, amenities, specifications)
    VALUES (p_org, left(btrim(v_p ->> 'name'), 200), v_slug,
            upper(left(replace(v_slug, '-', ''), 4)) || '-' || (1000 + floor(random() * 9000))::int,
            COALESCE((v_p ->> 'type')::project_type, 'residential'), v_category, 'launched',
            nullif(left(btrim(v_p ->> 'location'), 300), ''), nullif(left(btrim(v_p ->> 'city'), 120), ''),
            nullif(left(v_p ->> 'description', 4000), ''), nullif(left(btrim(v_p ->> 'rera_number'), 120), ''),
            nullif(left(btrim(v_p ->> 'approval_authority'), 120), ''),
            COALESCE(v_p -> 'amenities', '[]'::jsonb), COALESCE(v_p -> 'specifications', '{}'::jsonb))
    RETURNING id INTO v_project;
    v_created := true;
  ELSE
    RAISE EXCEPTION 'project import: unknown mode' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.inventory_items (org_id, project_id, import_reference_id, unit_number, category, status, area_value, area_unit,
    plot_area, plot_dimensions, is_corner_plot, facing, bhk_config, floor_number, tower_name, base_rate, total_price, custom_attributes)
  SELECT p_org, v_project, v_batch::text, left(btrim(u ->> 'unit_number'), 60),
         CASE WHEN v_category = 'mixed_use' AND u ? 'category' THEN (u ->> 'category')::project_category ELSE v_category END,
         COALESCE((u ->> 'status')::inventory_status, 'available'),
         (u ->> 'area_value')::numeric, COALESCE(u ->> 'area_unit', 'sqft'),
         CASE WHEN v_category = 'plotted_developments' THEN (u ->> 'area_value')::numeric END,
         nullif(left(u ->> 'plot_dimensions', 60), ''), COALESCE((u ->> 'is_corner_plot')::boolean, false),
         nullif(left(u ->> 'facing', 20), ''), nullif(left(u ->> 'bhk_config', 30), ''), (u ->> 'floor_number')::int,
         nullif(left(u ->> 'tower_name', 60), ''), (u ->> 'base_rate')::numeric, (u ->> 'total_price')::numeric,
         CASE WHEN coalesce(u ->> 'phase', '') <> '' THEN jsonb_build_object('phase', left(u ->> 'phase', 60)) ELSE '{}'::jsonb END
    FROM jsonb_array_elements(v_units) u;

  INSERT INTO public.project_import_batches (id, org_id, project_id, created_project, actor_profile_id, file_kind, file_sha256, source, unit_count, unit_statuses)
  VALUES (v_batch, p_org, v_project, v_created, p_actor, v_kind, COALESCE(v_request.file_sha256, nullif(p_payload ->> 'file_sha256', '')), v_source, v_count,
          (SELECT COALESCE(jsonb_object_agg(i.id::text, i.status::text), '{}'::jsonb) FROM public.inventory_items i
            WHERE i.org_id = p_org AND i.import_reference_id = v_batch::text));

  SELECT nullif(p.full_name, '') INTO v_label FROM public.profiles p WHERE p.id = p_actor;
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_profile_id, actor_label, action, target_type, target_id, metadata)
  VALUES (p_org, 'member', p_actor, v_label, 'project.imported', 'project', v_project::text,
          jsonb_build_object('batch_id', v_batch, 'file_kind', v_kind, 'source', v_source,
                             'unit_count', v_count, 'created_project', v_created, 'request_id', v_request.id));

  IF v_request.id IS NOT NULL THEN
    UPDATE public.project_import_requests SET status = 'imported', batch_id = v_batch, closed_at = now() WHERE id = v_request.id;
  END IF;

  RETURN jsonb_build_object('batch_id', v_batch, 'project_id', v_project, 'created_project', v_created, 'unit_count', v_count);
END;
$$;

CREATE OR REPLACE FUNCTION public.project_import_undo(p_org UUID, p_actor UUID, p_batch UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  b        public.project_import_batches%ROWTYPE;
  v_ids    UUID[];
  v_fk     RECORD;
  v_hit    BOOLEAN;
  v_label  TEXT;
  v_removed INTEGER;
BEGIN
  PERFORM public.project_import_assert_role(p_org, p_actor);
  SELECT * INTO b FROM public.project_import_batches WHERE id = p_batch AND org_id = p_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'project import: no such import in this workspace' USING ERRCODE = 'no_data_found'; END IF;
  IF b.status <> 'committed' THEN RAISE EXCEPTION 'project import: this import was already undone' USING ERRCODE = 'check_violation'; END IF;
  IF b.created_at < now() - interval '7 days' THEN
    RAISE EXCEPTION 'project import: imports can be undone for 7 days; this one is older' USING ERRCODE = 'check_violation';
  END IF;

  SELECT array_agg(id) INTO v_ids FROM public.inventory_items WHERE org_id = p_org AND import_reference_id = p_batch::text;
  v_ids := COALESCE(v_ids, ARRAY[]::uuid[]);

  -- Units imported as sold / booked / blocked are fine; a status that changed since the import is not.
  IF EXISTS (SELECT 1 FROM public.inventory_items i WHERE i.id = ANY (v_ids)
              AND i.status::text IS DISTINCT FROM COALESCE(b.unit_statuses ->> i.id::text, 'available')) THEN
    RAISE EXCEPTION 'project import: some imported units have been held, booked, sold or blocked (or put back on sale) since the import, so it can no longer be undone' USING ERRCODE = 'check_violation';
  END IF;
  -- Anything else that points at one of these units (holds, bookings, deals, lead links, site visits, map shapes…).
  FOR v_fk IN
    SELECT c.conrelid::regclass AS tbl, a.attname AS col
      FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f' AND c.confrelid = 'public.inventory_items'::regclass AND array_length(c.conkey, 1) = 1
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I = ANY ($1))', v_fk.tbl, v_fk.col) INTO v_hit USING v_ids;
    IF v_hit THEN
      RAISE EXCEPTION 'project import: some imported units are already in use (%), so the import can no longer be undone', v_fk.tbl USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  -- A project the import created goes too, unless anything else has been added to it since.
  IF b.created_project AND b.project_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.inventory_items WHERE project_id = b.project_id AND NOT (id = ANY (v_ids)))
       OR EXISTS (SELECT 1 FROM public.leads_all WHERE project_id = b.project_id) THEN
      RAISE EXCEPTION 'project import: the imported project now has other units or leads, so the import can no longer be undone' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  DELETE FROM public.inventory_items WHERE id = ANY (v_ids);
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  IF b.created_project AND b.project_id IS NOT NULL THEN
    DELETE FROM public.projects WHERE id = b.project_id AND org_id = p_org;
  END IF;
  UPDATE public.project_import_batches SET status = 'undone', undone_at = now(), undone_by = p_actor WHERE id = p_batch;

  SELECT nullif(p.full_name, '') INTO v_label FROM public.profiles p WHERE p.id = p_actor;
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_profile_id, actor_label, action, target_type, target_id, metadata)
  VALUES (p_org, 'member', p_actor, v_label, 'project.import_undone', 'project', b.project_id::text,
          jsonb_build_object('batch_id', p_batch, 'units_removed', v_removed, 'project_removed', b.created_project));
  RETURN jsonb_build_object('batch_id', p_batch, 'units_removed', v_removed, 'project_removed', b.created_project);
END;
$$;

REVOKE ALL ON FUNCTION public.project_import_assert_role(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.project_import_commit(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.project_import_undo(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.project_import_assert_role(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.project_import_commit(UUID, UUID, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.project_import_undo(UUID, UUID, UUID) TO service_role;

COMMENT ON TABLE public.project_import_extractions IS 'Project importer: 24-hour cache of extracted drafts by file hash + daily AI-read count. Server only.';
COMMENT ON TABLE public.project_import_batches IS 'Project importer: one row per confirmed import; units carry the id in inventory_items.import_reference_id. Server only.';
COMMENT ON TABLE public.project_import_requests IS 'Project importer: PDFs / pictures sent to Production X; staff prepare a draft in the console, the workspace confirms it. Server only.';
COMMENT ON TABLE public.project_import_aliases IS 'Project importer: learned column titles / abbreviations per workspace (no unit or buyer data). Server only.';
