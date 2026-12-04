-- 20260129_lead_import_columns.sql — smart lead import remembers, per workspace, which RE field each spreadsheet
-- column title was matched to ("Mobile No." → phone, "Lead Stage" → stage), so the next file from the same CRM is
-- matched without asking again (lib/import/smart.ts). Additive only.
--
--   • One row per workspace and normalised column title. Holds titles and field names only — never lead data.
--   • Read and written only by the server (GET/POST /api/leads/import/columns) after the caller is checked as an
--     owner, admin or manager of that workspace; every query there is scoped by org_id. No client grants.

CREATE TABLE IF NOT EXISTS public.lead_import_columns (
  org_id      UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  header_key  TEXT NOT NULL CHECK (char_length(header_key) BETWEEN 1 AND 120),
  field       TEXT NOT NULL CHECK (field IN (
                'name', 'first_name', 'last_name', 'phone', 'alt_phone', 'email', 'source', 'status', 'priority', 'budget',
                'budget_min', 'budget_max', 'created_at', 'owner', 'project', 'campaign', 'configuration', 'location',
                'notes', 'extra', 'ignore')),
  updated_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, header_key)
);
CREATE INDEX IF NOT EXISTS idx_lead_import_columns_updated_by ON public.lead_import_columns (updated_by);

ALTER TABLE public.lead_import_columns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lead_import_columns FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.lead_import_columns TO service_role;

COMMENT ON TABLE public.lead_import_columns IS 'Smart lead import: column title → RE field, remembered per workspace. Server only (service role).';
