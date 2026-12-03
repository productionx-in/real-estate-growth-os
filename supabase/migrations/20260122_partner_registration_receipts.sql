-- 20260122_partner_registration_receipts.sql — zero-login channel-partner registration, made dispute-proof.
--   * org_settings.partners: the workspace's attribution window ({"attributionDays": 45}, 7–180 days).
--   * lead_partner_attributions: records which link credited the buyer (registration link or map link) and the
--     project it was for.
--   * partner_registration_receipts: one row for every registration attempt from a partner's link: credited,
--     already theirs, or a conflict with another partner's earlier, unexpired credit. Each has a receipt number
--     and a timestamp the partner sees, so "who registered first" is a lookup, not an argument.
--   * claim_partner_attribution(): the credit is taken atomically, by phone number + project across the workspace's
--     live leads (intake may keep a repeat enquiry as its own record). Two partners registering the same buyer at
--     the same moment: exactly one is credited, and an unexpired credit is never silently overwritten.
-- Tables and the function are server-only (service role); routes authorise and rate-limit first.
BEGIN;

ALTER TABLE public.org_settings
  ADD COLUMN IF NOT EXISTS partners JSONB NOT NULL DEFAULT '{}'::jsonb;
COMMENT ON COLUMN public.org_settings.partners IS
  'Channel-partner rules set by owners/admins: {"attributionDays": 7..180}. Missing means 45 days.';

ALTER TABLE public.lead_partner_attributions
  ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL;
ALTER TABLE public.lead_partner_attributions DROP CONSTRAINT IF EXISTS lead_partner_attributions_source_check;
ALTER TABLE public.lead_partner_attributions
  ADD CONSTRAINT lead_partner_attributions_source_check CHECK (source IN ('map_link', 'registration_link'));
CREATE INDEX IF NOT EXISTS idx_lead_partner_attr_project ON public.lead_partner_attributions (project_id);

CREATE TABLE IF NOT EXISTS public.partner_registration_receipts (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id              UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  channel_partner_id  UUID NOT NULL REFERENCES public.channel_partners(id) ON DELETE CASCADE,
  lead_id             UUID REFERENCES public.leads_all(id) ON DELETE SET NULL,
  project_id          UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  receipt_number      TEXT NOT NULL UNIQUE CHECK (receipt_number ~ '^RR-[0-9]{8}-[A-Z0-9]{6}$'),
  outcome             TEXT NOT NULL CHECK (outcome IN ('credited', 'already_yours', 'conflict')),
  buyer_name          TEXT NOT NULL CHECK (char_length(buyer_name) BETWEEN 1 AND 80),
  phone_last4         TEXT NOT NULL CHECK (phone_last4 ~ '^[0-9]{4}$'),
  locked_until        TIMESTAMPTZ,
  earlier_credit_at   TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_partner_receipts_org_created ON public.partner_registration_receipts (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_partner_receipts_partner ON public.partner_registration_receipts (channel_partner_id);
CREATE INDEX IF NOT EXISTS idx_partner_receipts_lead ON public.partner_registration_receipts (lead_id);
CREATE INDEX IF NOT EXISTS idx_partner_receipts_project ON public.partner_registration_receipts (project_id);

ALTER TABLE public.partner_registration_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.partner_registration_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.partner_registration_receipts TO service_role;

-- Credit a lead to a partner unless another partner already holds an unexpired credit for the same buyer: the same
-- lead, or any live lead in the workspace with the same phone number for the same project (or where either side has
-- no project). Claims for one phone number are serialised (advisory lock), so of two simultaneous claims exactly one
-- wins even when intake made two lead records. A repeat by the partner who holds the credit keeps its original
-- dates. With p_receipt, every attempt leaves a receipt.
CREATE OR REPLACE FUNCTION public.claim_partner_attribution(
  p_org UUID, p_lead UUID, p_partner UUID, p_days INTEGER, p_source TEXT,
  p_project UUID DEFAULT NULL, p_receipt BOOLEAN DEFAULT FALSE, p_buyer_name TEXT DEFAULT NULL, p_phone_last4 TEXT DEFAULT NULL)
RETURNS TABLE (outcome TEXT, receipt_number TEXT, credited_at TIMESTAMPTZ, locked_until TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_days INTEGER := greatest(7, least(180, coalesce(p_days, 45)));
  v_phone TEXT;
  v_project UUID;
  v_hold public.lead_partner_attributions;
  v_created TIMESTAMPTZ;
  v_until TIMESTAMPTZ;
  v_outcome TEXT;
  v_receipt TEXT;
BEGIN
  SELECT l.phone INTO v_phone FROM public.leads_all l WHERE l.id = p_lead AND l.org_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'lead not in workspace' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.channel_partners WHERE id = p_partner AND org_id = p_org AND status = 'active') THEN
    RAISE EXCEPTION 'partner not active in workspace' USING ERRCODE = '22023';
  END IF;
  SELECT id INTO v_project FROM public.projects WHERE id = p_project AND org_id = p_org;
  v_phone := nullif(btrim(v_phone), '');
  PERFORM pg_advisory_xact_lock(hashtextextended('partner-claim:' || p_org::text || ':' || coalesce(v_phone, p_lead::text), 0));

  -- The credit that decides: another partner's first, then this partner's own; oldest first.
  SELECT a.* INTO v_hold
    FROM public.lead_partner_attributions a
    JOIN public.leads_all l ON l.id = a.lead_id
   WHERE a.org_id = p_org AND a.locked_until > now()
     AND (a.lead_id = p_lead
          OR (v_phone IS NOT NULL AND l.phone = v_phone AND l.deleted_at IS NULL
              AND (a.project_id IS NULL OR v_project IS NULL OR a.project_id = v_project)))
   ORDER BY (a.channel_partner_id <> p_partner) DESC, a.created_at ASC
   LIMIT 1;

  IF FOUND AND v_hold.channel_partner_id <> p_partner THEN
    v_outcome := 'conflict'; v_created := v_hold.created_at; v_until := NULL;
  ELSIF FOUND THEN
    v_outcome := 'already_yours'; v_created := v_hold.created_at; v_until := v_hold.locked_until;
    -- A new record for the same buyer carries the partner's existing credit, with the same dates.
    INSERT INTO public.lead_partner_attributions AS a (lead_id, org_id, channel_partner_id, source, project_id, locked_until, created_at)
    VALUES (p_lead, p_org, p_partner, p_source, coalesce(v_project, v_hold.project_id), v_hold.locked_until, v_hold.created_at)
    ON CONFLICT (lead_id) DO UPDATE
       SET channel_partner_id = EXCLUDED.channel_partner_id, source = EXCLUDED.source, project_id = EXCLUDED.project_id,
           locked_until = EXCLUDED.locked_until, created_at = EXCLUDED.created_at
     WHERE a.locked_until <= now();
  ELSE
    v_outcome := 'credited'; v_created := now(); v_until := now() + make_interval(days => v_days);
    INSERT INTO public.lead_partner_attributions AS a (lead_id, org_id, channel_partner_id, source, project_id, locked_until, created_at)
    VALUES (p_lead, p_org, p_partner, p_source, v_project, v_until, v_created)
    ON CONFLICT (lead_id) DO UPDATE
       SET channel_partner_id = EXCLUDED.channel_partner_id, source = EXCLUDED.source, project_id = EXCLUDED.project_id,
           locked_until = EXCLUDED.locked_until, created_at = EXCLUDED.created_at
     WHERE a.locked_until <= now();
  END IF;

  IF p_receipt THEN
    v_receipt := 'RR-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD') || '-'
                 || upper(substr(md5(random()::text || clock_timestamp()::text || p_lead::text), 1, 6));
    INSERT INTO public.partner_registration_receipts
      (org_id, channel_partner_id, lead_id, project_id, receipt_number, outcome, buyer_name, phone_last4, locked_until, earlier_credit_at)
    VALUES (p_org, p_partner, p_lead, v_project, v_receipt, v_outcome, left(coalesce(nullif(btrim(p_buyer_name), ''), 'Buyer'), 80),
            coalesce(p_phone_last4, right(regexp_replace(coalesce(v_phone, ''), '\D', '', 'g'), 4), '0000'),
            v_until, CASE WHEN v_outcome = 'credited' THEN NULL ELSE v_created END);
  END IF;

  RETURN QUERY SELECT v_outcome, v_receipt, v_created, v_until;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_partner_attribution(UUID, UUID, UUID, INTEGER, TEXT, UUID, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_partner_attribution(UUID, UUID, UUID, INTEGER, TEXT, UUID, BOOLEAN, TEXT, TEXT) TO service_role;

COMMIT;
