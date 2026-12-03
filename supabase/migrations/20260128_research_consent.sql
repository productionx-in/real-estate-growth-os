-- 20260128_research_consent.sql — Console → Research & client data.
--
-- Research rows are anonymised lead attributes (no names, phone numbers, e-mails, notes, addresses or lead ids) from
-- workspaces that have consented. Consent needs BOTH sides, and either side can withdraw it at any time:
--   * the workspace owner switches research_opt_in on in their own Settings (set_research_owner_consent), and
--   * Production X records the signed agreement reference in the Console (set_research_agreement).
-- Only the server can change these columns (trigger below): workspace admins can otherwise update their own
-- organisations row, and staff could otherwise grant themselves customer data.
--
-- Staff access is by grant: the Platform Owner always has it; anyone else needs an active row in
-- platform_staff_capabilities (researchDataView / researchDataExport), granted and revoked in Console → Staff.

-- ── Consent columns ────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.organisations
  ADD COLUMN IF NOT EXISTS research_opt_in BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS research_opt_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS research_opt_in_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS research_agreement_ref TEXT
    CHECK (research_agreement_ref IS NULL OR char_length(btrim(research_agreement_ref)) BETWEEN 3 AND 120),
  ADD COLUMN IF NOT EXISTS research_agreement_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS research_agreement_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.organisations.research_opt_in IS
  'Workspace owner''s consent to anonymised research use. Rows appear in research only with research_agreement_ref set too.';
COMMENT ON COLUMN public.organisations.research_agreement_ref IS
  'Signed research agreement reference, recorded by Production X. Required together with research_opt_in.';

CREATE OR REPLACE FUNCTION public.research_columns_server_only()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.research_opt_in OR NEW.research_opt_in_at IS NOT NULL OR NEW.research_opt_in_by IS NOT NULL
       OR NEW.research_agreement_ref IS NOT NULL OR NEW.research_agreement_at IS NOT NULL OR NEW.research_agreement_by IS NOT NULL THEN
      RAISE EXCEPTION 'research consent can only be set through RE' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.research_opt_in IS DISTINCT FROM OLD.research_opt_in
     OR NEW.research_opt_in_at IS DISTINCT FROM OLD.research_opt_in_at
     OR NEW.research_opt_in_by IS DISTINCT FROM OLD.research_opt_in_by
     OR NEW.research_agreement_ref IS DISTINCT FROM OLD.research_agreement_ref
     OR NEW.research_agreement_at IS DISTINCT FROM OLD.research_agreement_at
     OR NEW.research_agreement_by IS DISTINCT FROM OLD.research_agreement_by THEN
    RAISE EXCEPTION 'research consent can only be changed through RE' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_organisations_research_server_only ON public.organisations;
CREATE TRIGGER trg_organisations_research_server_only BEFORE INSERT OR UPDATE ON public.organisations
  FOR EACH ROW EXECUTE FUNCTION public.research_columns_server_only();

-- Owner side. Audited in the workspace's own log, in the same transaction.
CREATE OR REPLACE FUNCTION public.set_research_owner_consent(
  p_org UUID, p_on BOOLEAN, p_actor UUID, p_actor_profile UUID, p_actor_label TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_before BOOLEAN; v_ref TEXT;
BEGIN
  SELECT research_opt_in, research_agreement_ref INTO v_before, v_ref FROM public.organisations WHERE id = p_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'no such workspace'; END IF;
  IF v_before = p_on THEN RETURN; END IF;
  UPDATE public.organisations
     SET research_opt_in = p_on,
         research_opt_in_at = CASE WHEN p_on THEN now() END,
         research_opt_in_by = CASE WHEN p_on THEN p_actor END
   WHERE id = p_org;
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_user_id, actor_profile_id, actor_label, action, target_type, target_id, metadata)
  VALUES (p_org, 'member', p_actor, p_actor_profile, p_actor_label,
          CASE WHEN p_on THEN 'research.consent_given' ELSE 'research.consent_withdrawn' END,
          'organisation', p_org::text, jsonb_build_object('active_now', p_on AND v_ref IS NOT NULL));
END;
$$;

-- Production X side. Audited in the platform log and shown in the workspace's own log (actor_kind 'platform').
CREATE OR REPLACE FUNCTION public.set_research_agreement(
  p_org UUID, p_ref TEXT, p_actor UUID, p_actor_role public.platform_role, p_actor_label TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_before TEXT; v_opt BOOLEAN; v_ref TEXT := nullif(btrim(coalesce(p_ref, '')), '');
BEGIN
  SELECT research_agreement_ref, research_opt_in INTO v_before, v_opt FROM public.organisations WHERE id = p_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'no such workspace'; END IF;
  IF v_before IS NOT DISTINCT FROM v_ref THEN RETURN; END IF;
  UPDATE public.organisations
     SET research_agreement_ref = v_ref,
         research_agreement_at = CASE WHEN v_ref IS NOT NULL THEN now() END,
         research_agreement_by = CASE WHEN v_ref IS NOT NULL THEN p_actor END
   WHERE id = p_org;
  INSERT INTO public.platform_audit_logs (actor_user_id, actor_role, action, target_entity_type, target_entity_id, metadata)
  VALUES (p_actor, p_actor_role, CASE WHEN v_ref IS NOT NULL THEN 'research.agreement_recorded' ELSE 'research.agreement_cleared' END,
          'organisation', p_org, jsonb_build_object('agreement_ref', v_ref, 'previous_ref', v_before, 'active_now', v_opt AND v_ref IS NOT NULL));
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_user_id, actor_label, action, target_type, target_id, metadata)
  VALUES (p_org, 'platform', p_actor, coalesce(p_actor_label, 'Production X'),
          CASE WHEN v_ref IS NOT NULL THEN 'research.agreement_recorded' ELSE 'research.agreement_cleared' END,
          'organisation', p_org::text, jsonb_build_object('agreement_ref', v_ref));
END;
$$;

REVOKE ALL ON FUNCTION public.set_research_owner_consent(UUID, BOOLEAN, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_research_agreement(UUID, TEXT, UUID, public.platform_role, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.research_columns_server_only() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_research_owner_consent(UUID, BOOLEAN, UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_research_agreement(UUID, TEXT, UUID, public.platform_role, TEXT) TO service_role;

-- ── Staff grants (Console → Staff) ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.platform_staff_capabilities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  capability TEXT NOT NULL CHECK (capability IN ('researchDataView', 'researchDataExport')),
  granted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at TIMESTAMPTZ,
  CHECK (revoked_by IS NULL OR revoked_at IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS platform_staff_capabilities_one_active
  ON public.platform_staff_capabilities (user_id, capability) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_platform_staff_capabilities_granted_by ON public.platform_staff_capabilities (granted_by);
CREATE INDEX IF NOT EXISTS idx_platform_staff_capabilities_revoked_by ON public.platform_staff_capabilities (revoked_by);
ALTER TABLE public.platform_staff_capabilities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_staff_capabilities FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.platform_staff_capabilities TO service_role;

-- ── Anonymised research rows ─────────────────────────────────────────────────────────────────
-- A private salt makes research_id stable across exports but impossible to turn back into a lead id.
CREATE TABLE IF NOT EXISTS public.research_salt (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  salt TEXT NOT NULL DEFAULT encode(extensions.gen_random_bytes(32), 'hex')
);
INSERT INTO public.research_salt (id) VALUES (true) ON CONFLICT DO NOTHING;
ALTER TABLE public.research_salt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.research_salt FROM PUBLIC, anon, authenticated, service_role;

-- Consent is enforced here, so no query against the view can reach a workspace that has not consented on both
-- sides. A corridor or city with fewer than 5 research leads in its workspace is reported as 'Other'.
CREATE OR REPLACE VIEW public.research_leads WITH (security_barrier = true) AS
WITH consented AS (
  SELECT o.id, o.name, o.type FROM public.organisations o
   WHERE o.research_opt_in AND o.research_agreement_ref IS NOT NULL AND NOT o.is_demo
), base AS (
  SELECT l.id, l.org_id, c.name AS client_name, c.type AS client_type, l.source::text AS source, l.status::text AS stage,
         l.req_categories[1]::text AS category, nullif(btrim(l.req_configurations[1]), '') AS configuration,
         nullif(btrim(l.req_facing[1]), '') AS facing,
         nullif(btrim(coalesce(nullif(btrim(l.req_locations[1]), ''), p.location)), '') AS corridor_raw,
         nullif(btrim(p.city), '') AS city_raw,
         coalesce(l.budget_max, l.budget_min) AS budget, coalesce(l.req_max_area, l.req_min_area) AS area,
         CASE WHEN l.first_action_at IS NOT NULL
              THEN greatest(0, extract(epoch FROM l.first_action_at - coalesce(l.received_at, l.created_at)) / 60) END AS response_min,
         l.created_at
    FROM public.leads_all l
    JOIN consented c ON c.id = l.org_id
    LEFT JOIN public.projects p ON p.id = l.project_id
   WHERE l.deleted_at IS NULL AND l.merged_into_id IS NULL AND NOT coalesce(l.is_duplicate, false)
), counted AS (
  SELECT b.*,
         count(*) OVER (PARTITION BY b.org_id, lower(b.corridor_raw)) AS corridor_n,
         count(*) OVER (PARTITION BY b.org_id, lower(b.city_raw)) AS city_n
    FROM base b
)
SELECT
  md5(c.id::text || s.salt) AS research_id,
  c.org_id,
  c.client_name,
  CASE c.client_type::text WHEN 'developer' THEN 'developer' ELSE 'agency' END AS client_type,
  c.source AS lead_source,
  CASE c.category WHEN 'apartments' THEN 'flat' WHEN 'plotted_developments' THEN 'plot'
       WHEN 'villas_gated_communities' THEN 'villa' WHEN 'commercial_sale' THEN 'commercial'
       WHEN 'mixed_use' THEN 'mixed_use' ELSE 'not_given' END AS property_type,
  coalesce(c.configuration, 'Not given') AS configuration,
  CASE WHEN c.area IS NULL THEN 'not_given' WHEN c.area < 200 THEN 'under_200' WHEN c.area < 500 THEN '200_500'
       WHEN c.area < 1000 THEN '500_1000' WHEN c.area < 2000 THEN '1000_2000' ELSE '2000_plus' END AS area_band,
  CASE WHEN c.budget IS NULL OR c.budget <= 0 THEN 'not_given' WHEN c.budget < 5000000 THEN 'under_50l'
       WHEN c.budget < 10000000 THEN '50l_1cr' WHEN c.budget < 20000000 THEN '1cr_2cr'
       WHEN c.budget < 50000000 THEN '2cr_5cr' ELSE '5cr_plus' END AS budget_band,
  coalesce(c.facing, 'Not given') AS facing,
  CASE WHEN c.corridor_raw IS NULL THEN 'Not given' WHEN c.corridor_n < 5 THEN 'Other' ELSE initcap(c.corridor_raw) END AS corridor,
  CASE WHEN c.city_raw IS NULL THEN 'Not given' WHEN c.city_n < 5 THEN 'Other' ELSE initcap(c.city_raw) END AS city,
  c.stage,
  CASE WHEN c.response_min IS NULL THEN 'no_response' WHEN c.response_min < 5 THEN 'under_5m'
       WHEN c.response_min < 15 THEN '5_15m' WHEN c.response_min < 60 THEN '15_60m'
       WHEN c.response_min < 240 THEN '1_4h' WHEN c.response_min < 1440 THEN '4_24h' ELSE 'over_24h' END AS response_band,
  CASE WHEN c.response_min IS NULL THEN 7 WHEN c.response_min < 5 THEN 1 WHEN c.response_min < 15 THEN 2
       WHEN c.response_min < 60 THEN 3 WHEN c.response_min < 240 THEN 4 WHEN c.response_min < 1440 THEN 5 ELSE 6 END AS response_rank,
  CASE
    WHEN EXISTS (SELECT 1 FROM public.site_visits v WHERE v.lead_id = c.id AND v.status IN ('completed', 'checked_in')) THEN 'visited'
    WHEN EXISTS (SELECT 1 FROM public.site_visits v WHERE v.lead_id = c.id AND v.status IN ('scheduled', 'rescheduled')) THEN 'scheduled'
    WHEN EXISTS (SELECT 1 FROM public.site_visits v WHERE v.lead_id = c.id AND v.status = 'no_show') THEN 'no_show'
    WHEN EXISTS (SELECT 1 FROM public.site_visits v WHERE v.lead_id = c.id AND v.status = 'cancelled') THEN 'cancelled'
    ELSE 'none' END AS site_visit,
  (c.created_at AT TIME ZONE 'Asia/Kolkata')::date AS created_on
FROM counted c CROSS JOIN public.research_salt s;

COMMENT ON VIEW public.research_leads IS
  'Anonymised research rows from workspaces with owner consent AND a recorded agreement. Server (service_role) only.';
REVOKE ALL ON public.research_leads FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.research_leads TO service_role;

-- ── Client directory (Console → Research & client data → Clients) ─────────────────────────────
-- Account details only: the same workspace and owner contact details the console already shows on a workspace page.
CREATE OR REPLACE VIEW public.platform_client_directory WITH (security_barrier = true) AS
SELECT
  o.id AS org_id, o.name, CASE o.type::text WHEN 'developer' THEN 'developer' ELSE 'agency' END AS client_type,
  o.plan::text AS plan, o.lifecycle_state, o.created_at AS onboarded_at,
  (SELECT p.city FROM public.projects p WHERE p.org_id = o.id AND nullif(btrim(p.city), '') IS NOT NULL
    GROUP BY p.city ORDER BY count(*) DESC, p.city LIMIT 1) AS city,
  (SELECT count(*) FROM public.projects p WHERE p.org_id = o.id AND p.status::text <> 'completed')::int AS active_projects,
  own.full_name AS owner_name, own.email AS owner_email, own.phone AS owner_phone,
  o.research_opt_in, o.research_agreement_ref,
  (o.research_opt_in AND o.research_agreement_ref IS NOT NULL) AS research_active
FROM public.organisations o
LEFT JOIN LATERAL (
  SELECT pr.full_name, u.email::text AS email, pr.phone
    FROM public.org_members m JOIN public.profiles pr ON pr.id = m.profile_id LEFT JOIN auth.users u ON u.id = pr.auth_user_id
   WHERE m.org_id = o.id AND m.role = 'owner' AND m.status = 'active'
   ORDER BY m.joined_at NULLS LAST LIMIT 1
) own ON true
WHERE NOT o.is_demo;

REVOKE ALL ON public.platform_client_directory FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.platform_client_directory TO service_role;
