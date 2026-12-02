-- 20260115_spatial_map.sql
-- Spatial selling loop on the shared plot map (docs: RE Spatial Map model, Sprint B):
--   * lead_unit_links: the exact plot/unit a lead enquired about (or a rep linked), shown on the lead.
--   * channel_partners.share_code + lead_partner_attributions: a broker's tagged map link (?cp=CODE) credits the
--     buyers who enquire through it for 45 days; the first broker keeps the lock until it expires.
--   * lead_map_shares + record_map_share_view(): a rep shares the map with one buyer (?v=TOKEN); the first time
--     it is opened the lead gets an activity entry and the rep an alert. Later opens only count.
-- All tables are server-only (service role); every read and write goes through authorised server code.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lead_unit_links (
  lead_id     UUID NOT NULL REFERENCES public.leads_all(id) ON DELETE CASCADE,
  unit_id     UUID NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  org_id      UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  source      TEXT NOT NULL DEFAULT 'map_enquiry' CHECK (source IN ('map_enquiry', 'map_visit_request', 'rep')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (lead_id, unit_id)
);
CREATE INDEX IF NOT EXISTS idx_lead_unit_links_unit ON public.lead_unit_links (unit_id);
CREATE INDEX IF NOT EXISTS idx_lead_unit_links_org ON public.lead_unit_links (org_id);

ALTER TABLE public.channel_partners ADD COLUMN IF NOT EXISTS share_code TEXT;
DO $$ BEGIN
  ALTER TABLE public.channel_partners ADD CONSTRAINT channel_partners_share_code_format CHECK (share_code IS NULL OR share_code ~ '^[A-Z0-9]{6,12}$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_channel_partners_share_code ON public.channel_partners (share_code) WHERE share_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.lead_partner_attributions (
  lead_id            UUID PRIMARY KEY REFERENCES public.leads_all(id) ON DELETE CASCADE,
  org_id             UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  channel_partner_id UUID NOT NULL REFERENCES public.channel_partners(id) ON DELETE CASCADE,
  source             TEXT NOT NULL DEFAULT 'map_link' CHECK (source IN ('map_link')),
  locked_until       TIMESTAMPTZ NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lead_partner_attr_partner ON public.lead_partner_attributions (channel_partner_id);
CREATE INDEX IF NOT EXISTS idx_lead_partner_attr_org ON public.lead_partner_attributions (org_id);

CREATE TABLE IF NOT EXISTS public.lead_map_shares (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  lead_id         UUID NOT NULL REFERENCES public.leads_all(id) ON DELETE CASCADE,
  layout_id       UUID NOT NULL REFERENCES public.plot_layouts(id) ON DELETE CASCADE,
  share_token     TEXT NOT NULL UNIQUE CHECK (share_token ~ '^[A-Za-z0-9_-]{32,64}$'),
  created_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at      TIMESTAMPTZ NOT NULL DEFAULT now() + interval '90 days',
  view_count      INTEGER NOT NULL DEFAULT 0,
  first_viewed_at TIMESTAMPTZ,
  last_viewed_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_lead_map_shares_lead ON public.lead_map_shares (lead_id);
CREATE INDEX IF NOT EXISTS idx_lead_map_shares_org ON public.lead_map_shares (org_id);
CREATE INDEX IF NOT EXISTS idx_lead_map_shares_layout ON public.lead_map_shares (layout_id);
CREATE INDEX IF NOT EXISTS idx_lead_map_shares_creator ON public.lead_map_shares (created_by);

ALTER TABLE public.lead_unit_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_partner_attributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_map_shares ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lead_unit_links, public.lead_partner_attributions, public.lead_map_shares FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lead_unit_links, public.lead_partner_attributions, public.lead_map_shares TO service_role;

-- A shared map opened by its buyer: count it; on the first open, note it on the lead and alert the rep.
-- Returns the lead's org and the map's layout, or nothing when the token is unknown or expired.
CREATE OR REPLACE FUNCTION public.record_map_share_view(p_token TEXT)
RETURNS TABLE (org_id UUID, lead_id UUID, layout_id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  s public.lead_map_shares;
  v_owner UUID;
  v_name TEXT;
BEGIN
  UPDATE public.lead_map_shares m
     SET view_count = m.view_count + 1,
         first_viewed_at = coalesce(m.first_viewed_at, now()),
         last_viewed_at = now()
   WHERE m.share_token = p_token AND m.expires_at > now()
  RETURNING m.* INTO s;
  IF s.id IS NULL THEN RETURN; END IF;

  IF s.view_count = 1 THEN
    SELECT l.assigned_to, l.name INTO v_owner, v_name FROM public.leads_all l WHERE l.id = s.lead_id;
    IF coalesce(s.created_by, v_owner) IS NOT NULL THEN
      INSERT INTO public.lead_activities (lead_id, actor_id, type, note, metadata)
      VALUES (s.lead_id, coalesce(s.created_by, v_owner), 'note_added', 'Opened the plot map you shared',
              jsonb_build_object('event', 'map_viewed', 'share_id', s.id, 'layout_id', s.layout_id));
      PERFORM public.regrow_notify(s.org_id, coalesce(v_owner, s.created_by), 'document_viewed',
        coalesce(v_name, 'Your buyer') || ' opened the plot map', 'A good moment to call.', s.lead_id, 'mapview:' || s.id);
    END IF;
  END IF;
  RETURN QUERY SELECT s.org_id, s.lead_id, s.layout_id;
END;
$$;
REVOKE ALL ON FUNCTION public.record_map_share_view(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_map_share_view(TEXT) TO service_role;

COMMIT;
