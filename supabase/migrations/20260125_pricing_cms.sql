-- 20260125_pricing_cms.sql — Platform console → Pricing: the Platform Owner and platform admins create and change
-- plans, prices, pricing models and discounts without a code change (docs/product/PRICING_CMS.md).
--
--   * subscription_plan_versions gains how the price was set up (pricing_model, min_users, annual set-up, setup fee)
--     and annual_seat_months: what an extra user costs on annual billing, in months (was a fixed 10).
--     A change is always a NEW version (save_plan_version): customers keep the version and contracted prices they
--     bought (org_subscriptions.contracted_*), so editing a price never changes an existing customer's bill.
--   * subscription_plans gains how the plan shows on the public website (visible, order, badge, audience, limits,
--     button, website features).
--   * pricing_settings (one row): whether amounts are shown on the website at all.
--   * pricing_discounts + pricing_discount_redemptions: codes and automatic offers (percent or amount; once, for
--     N billing periods or for as long as the plan runs; by plan and billing cycle; validity window; use limit).
--   * Self-serve billing applies them: billing_issue_plan_invoice takes an optional code (or the best automatic
--     offer), records it on the invoice and the subscription; renewals keep applying a repeating discount.
--     Extra-user charges on annual plans use the contracted annual_seat_months.
-- All of it is server-only (service role); console routes check the staff role and write the platform audit log.
BEGIN;

-- ── 1. How a version's price was set up ─────────────────────────────────────────────────────────
ALTER TABLE public.subscription_plan_versions
  ADD COLUMN IF NOT EXISTS pricing_model TEXT NOT NULL DEFAULT 'package',
  ADD COLUMN IF NOT EXISTS min_users INTEGER,
  ADD COLUMN IF NOT EXISTS annual_pricing TEXT NOT NULL DEFAULT 'explicit',
  ADD COLUMN IF NOT EXISTS annual_value NUMERIC(6, 2),
  ADD COLUMN IF NOT EXISTS annual_seat_months NUMERIC(5, 2) NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS setup_fee_cents BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS change_note TEXT;
DO $$ BEGIN
  ALTER TABLE public.subscription_plan_versions ADD CONSTRAINT spv_pricing_model_check CHECK (pricing_model IN ('package', 'per_user', 'fixed', 'quote'));
  ALTER TABLE public.subscription_plan_versions ADD CONSTRAINT spv_annual_pricing_check CHECK (annual_pricing IN ('explicit', 'percent_off', 'months_free', 'none'));
  ALTER TABLE public.subscription_plan_versions ADD CONSTRAINT spv_annual_seat_months_check CHECK (annual_seat_months > 0 AND annual_seat_months <= 12);
  ALTER TABLE public.subscription_plan_versions ADD CONSTRAINT spv_min_users_check CHECK (min_users IS NULL OR min_users BETWEEN 1 AND 10000);
  ALTER TABLE public.subscription_plan_versions ADD CONSTRAINT spv_prices_nonneg_check CHECK (base_price_monthly_cents >= 0 AND base_price_annual_cents >= 0 AND additional_seat_price_cents >= 0 AND setup_fee_cents >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 2. How a plan shows on the website ──────────────────────────────────────────────────────────
ALTER TABLE public.subscription_plans
  ADD COLUMN IF NOT EXISTS public_visible BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS display_order INTEGER NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS highlight_label TEXT,
  ADD COLUMN IF NOT EXISTS audience TEXT,
  ADD COLUMN IF NOT EXISTS limits_label TEXT,
  ADD COLUMN IF NOT EXISTS cta_label TEXT,
  ADD COLUMN IF NOT EXISTS website_features JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
DO $$ BEGIN
  ALTER TABLE public.subscription_plans ADD CONSTRAINT sp_code_format_check CHECK (code ~ '^[a-z0-9][a-z0-9_]{1,39}$');
  ALTER TABLE public.subscription_plans ADD CONSTRAINT sp_website_features_array CHECK (jsonb_typeof(website_features) = 'array');
  -- Workspace provisioning (provision_organisation_atomic) finds a plan by tier name, by exact code, or by
  -- "<tier>_<org type>". A catalogue plan must never be able to match those, or provisioning becomes ambiguous.
  ALTER TABLE public.subscription_plans ADD CONSTRAINT sp_code_not_reserved CHECK (
    code !~ '^(free|starter|growth|enterprise|custom)(_(developer|channel_partner))?$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 3. Site-wide switch ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pricing_settings (
  id              SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  prices_published BOOLEAN NOT NULL DEFAULT false,
  default_cycle   TEXT NOT NULL DEFAULT 'annual' CHECK (default_cycle IN ('monthly', 'annual')),
  footnote        TEXT CHECK (footnote IS NULL OR char_length(footnote) <= 300),
  updated_by      UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.pricing_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ── 4. Discounts ────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pricing_discounts (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code             TEXT UNIQUE CHECK (code IS NULL OR code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
  name             TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  public_label     TEXT CHECK (public_label IS NULL OR char_length(public_label) <= 120),
  kind             TEXT NOT NULL CHECK (kind IN ('percent', 'amount')),
  percent_off      NUMERIC(5, 2) CHECK (percent_off IS NULL OR (percent_off > 0 AND percent_off <= 100)),
  amount_off_cents BIGINT CHECK (amount_off_cents IS NULL OR amount_off_cents > 0),
  plan_codes       TEXT[],                       -- NULL: every plan
  cycles           TEXT[] NOT NULL DEFAULT ARRAY['monthly', 'annual'],
  duration         TEXT NOT NULL DEFAULT 'once' CHECK (duration IN ('once', 'repeating', 'forever')),
  duration_periods INTEGER CHECK (duration_periods IS NULL OR duration_periods BETWEEN 1 AND 60),
  starts_at        TIMESTAMPTZ,
  ends_at          TIMESTAMPTZ,
  max_redemptions  INTEGER CHECK (max_redemptions IS NULL OR max_redemptions >= 1),
  redeemed_count   INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived')),
  show_on_website  BOOLEAN NOT NULL DEFAULT false,
  created_by       UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by       UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT pricing_discount_value CHECK ((kind = 'percent' AND percent_off IS NOT NULL AND amount_off_cents IS NULL)
                                        OR (kind = 'amount' AND amount_off_cents IS NOT NULL AND percent_off IS NULL)),
  CONSTRAINT pricing_discount_periods CHECK ((duration = 'repeating') = (duration_periods IS NOT NULL)),
  CONSTRAINT pricing_discount_window CHECK (starts_at IS NULL OR ends_at IS NULL OR starts_at < ends_at),
  CONSTRAINT pricing_discount_cycles CHECK (cycles <@ ARRAY['monthly', 'annual'] AND cardinality(cycles) >= 1)
);
CREATE INDEX IF NOT EXISTS idx_pricing_discounts_status ON public.pricing_discounts (status);

CREATE TABLE IF NOT EXISTS public.pricing_discount_redemptions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  discount_id  UUID NOT NULL REFERENCES public.pricing_discounts(id) ON DELETE RESTRICT,
  org_id       UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  invoice_id   UUID REFERENCES public.org_subscription_invoices(id) ON DELETE SET NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pricing_redemptions_discount ON public.pricing_discount_redemptions (discount_id);
CREATE INDEX IF NOT EXISTS idx_pricing_redemptions_org ON public.pricing_discount_redemptions (org_id);
CREATE INDEX IF NOT EXISTS idx_pricing_redemptions_invoice ON public.pricing_discount_redemptions (invoice_id);

ALTER TABLE public.org_subscription_invoices
  ADD COLUMN IF NOT EXISTS discount_id UUID REFERENCES public.pricing_discounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS discount_cents BIGINT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_invoices_discount ON public.org_subscription_invoices (discount_id);
ALTER TABLE public.org_subscriptions
  ADD COLUMN IF NOT EXISTS contracted_annual_seat_months NUMERIC(5, 2) NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS discount_id UUID REFERENCES public.pricing_discounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS discount_periods_left INTEGER;            -- NULL with a discount: for as long as the plan runs
CREATE INDEX IF NOT EXISTS idx_org_subscriptions_discount ON public.org_subscriptions (discount_id);

ALTER TABLE public.pricing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pricing_discounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pricing_discount_redemptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pricing_settings, public.pricing_discounts, public.pricing_discount_redemptions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.pricing_settings, public.pricing_discounts TO service_role;
GRANT SELECT, INSERT, DELETE ON public.pricing_discount_redemptions TO service_role;

-- ── 5. Save a plan version (a new one; the old one stays for the customers who bought it) ────────
CREATE OR REPLACE FUNCTION public.save_plan_version(p_plan_id UUID, p_actor UUID, v JSONB)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_next INT; v_id UUID;
BEGIN
  PERFORM 1 FROM public.subscription_plans WHERE id = p_plan_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'pricing: no such plan' USING ERRCODE = 'check_violation'; END IF;
  SELECT coalesce(max(version_number), 0) + 1 INTO v_next FROM public.subscription_plan_versions WHERE plan_id = p_plan_id;
  UPDATE public.subscription_plan_versions SET is_current = false WHERE plan_id = p_plan_id AND is_current;
  INSERT INTO public.subscription_plan_versions (plan_id, version_number, is_current, included_seats, max_projects, max_inventory_units,
    max_leads, trial_days, currency, base_price_monthly_cents, base_price_annual_cents, additional_seat_price_cents, features,
    pricing_model, min_users, annual_pricing, annual_value, annual_seat_months, setup_fee_cents, change_note, created_by)
  VALUES (p_plan_id, v_next, true, (v->>'included_seats')::int, nullif(v->>'max_projects', '')::int, nullif(v->>'max_inventory_units', '')::int,
    nullif(v->>'max_leads', '')::int, nullif(v->>'trial_days', '')::int, 'INR', (v->>'monthly_cents')::bigint, (v->>'annual_cents')::bigint,
    (v->>'seat_cents')::bigint, coalesce(v->'features', '[]'::jsonb), v->>'pricing_model', nullif(v->>'min_users', '')::int,
    v->>'annual_pricing', nullif(v->>'annual_value', '')::numeric, coalesce(nullif(v->>'annual_seat_months', '')::numeric, 10),
    coalesce(nullif(v->>'setup_fee_cents', '')::bigint, 0), nullif(v->>'change_note', ''), p_actor)
  RETURNING id INTO v_id;
  UPDATE public.subscription_plans SET updated_at = now(), updated_by = p_actor WHERE id = p_plan_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.save_plan_version(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_plan_version(UUID, UUID, JSONB) TO service_role;

-- ── 6. Discounts in billing ─────────────────────────────────────────────────────────────────────
-- The discount for a plan purchase: the code given (must be valid, else an error), or else the best automatic
-- offer (no code) that applies. Returns NULL when nothing applies.
CREATE OR REPLACE FUNCTION public.pricing_discount_for(p_org UUID, p_plan_code TEXT, p_cycle TEXT, p_subtotal BIGINT, p_code TEXT)
RETURNS TABLE (discount_id UUID, discount_cents BIGINT, duration TEXT, periods INT)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE d RECORD; v_code TEXT := nullif(upper(btrim(coalesce(p_code, ''))), '');
BEGIN
  FOR d IN
    SELECT x.* FROM public.pricing_discounts x
     WHERE x.status = 'active'
       AND (x.starts_at IS NULL OR x.starts_at <= now()) AND (x.ends_at IS NULL OR x.ends_at > now())
       AND (x.max_redemptions IS NULL OR x.redeemed_count < x.max_redemptions)
       AND (x.plan_codes IS NULL OR p_plan_code = ANY (x.plan_codes))
       AND p_cycle = ANY (x.cycles)
       AND NOT EXISTS (SELECT 1 FROM public.pricing_discount_redemptions r WHERE r.discount_id = x.id AND r.org_id = p_org)
       AND (CASE WHEN v_code IS NULL THEN x.code IS NULL ELSE x.code = v_code END)
     ORDER BY CASE WHEN x.kind = 'percent' THEN floor(p_subtotal * x.percent_off / 100) ELSE least(x.amount_off_cents, p_subtotal) END DESC
     LIMIT 1
  LOOP
    discount_id := d.id;
    discount_cents := least(p_subtotal, CASE WHEN d.kind = 'percent' THEN floor(p_subtotal * d.percent_off / 100)::bigint ELSE d.amount_off_cents END);
    duration := d.duration; periods := d.duration_periods;
    RETURN NEXT;
  END LOOP;
  IF v_code IS NOT NULL AND discount_id IS NULL THEN
    RAISE EXCEPTION 'billing: this discount code is not valid for this plan' USING ERRCODE = 'check_violation';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.pricing_discount_for(UUID, TEXT, TEXT, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pricing_discount_for(UUID, TEXT, TEXT, BIGINT, TEXT) TO service_role;

-- A plan can now be bought monthly only or annually only (a cycle priced at 0 is not offered).
CREATE OR REPLACE FUNCTION public.billing_plan_for(p_org UUID, p_plan_code TEXT)
RETURNS TABLE (version_id UUID, plan_code TEXT, tier TEXT, included_seats INT, monthly BIGINT, annual BIGINT, seat BIGINT)
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT v.id, p.code, p.tier, v.included_seats, v.base_price_monthly_cents, v.base_price_annual_cents, v.additional_seat_price_cents
  FROM public.subscription_plans p
  JOIN public.subscription_plan_versions v ON v.plan_id = p.id AND v.is_current
  JOIN public.organisations o ON o.id = p_org AND o.type = p.target_org_type
  WHERE p.code = p_plan_code AND p.is_active AND v.pricing_model <> 'quote'
    AND (v.base_price_monthly_cents > 0 OR v.base_price_annual_cents > 0)
$$;

DROP FUNCTION IF EXISTS public.billing_issue_plan_invoice(UUID, TEXT, TEXT, UUID);
CREATE OR REPLACE FUNCTION public.billing_issue_plan_invoice(p_org UUID, p_plan_code TEXT, p_cycle TEXT, p_actor_profile UUID, p_discount_code TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_plan RECORD; v_sub RECORD; v_sub_id UUID; v_list BIGINT; v_subtotal BIGINT; v_inv UUID; v_disc RECORD; v_months NUMERIC;
BEGIN
  IF p_cycle NOT IN ('monthly', 'annual') THEN RAISE EXCEPTION 'billing: cycle must be monthly or annual' USING ERRCODE = 'check_violation'; END IF;
  SELECT * INTO v_plan FROM public.billing_plan_for(p_org, p_plan_code);
  IF v_plan.version_id IS NULL THEN RAISE EXCEPTION 'billing: no such plan for this workspace' USING ERRCODE = 'check_violation'; END IF;
  v_list := CASE WHEN p_cycle = 'annual' THEN v_plan.annual ELSE v_plan.monthly END;
  IF v_list <= 0 THEN RAISE EXCEPTION 'billing: this plan is not offered with % billing', p_cycle USING ERRCODE = 'check_violation'; END IF;
  SELECT annual_seat_months INTO v_months FROM public.subscription_plan_versions WHERE id = v_plan.version_id;
  PERFORM 1 FROM public.organisations WHERE id = p_org FOR UPDATE;
  SELECT * INTO v_sub FROM public.org_subscriptions WHERE org_id = p_org FOR UPDATE;
  IF v_sub.id IS NOT NULL AND v_sub.status IN ('active', 'past_due') THEN
    RAISE EXCEPTION 'billing: the workspace already has an active plan; renew or add seats instead' USING ERRCODE = 'check_violation';
  END IF;
  -- One open plan invoice at a time: an earlier unpaid one is voided, and a discount it used is released.
  WITH voided AS (
    UPDATE public.org_subscription_invoices SET status = 'void', updated_at = now()
     WHERE org_id = p_org AND invoice_type = 'subscription' AND status = 'issued' RETURNING id
  ), released AS (
    DELETE FROM public.pricing_discount_redemptions r USING voided WHERE r.invoice_id = voided.id RETURNING r.discount_id
  )
  UPDATE public.pricing_discounts x SET redeemed_count = greatest(x.redeemed_count - c.n, 0), updated_at = now()
    FROM (SELECT discount_id, count(*)::int AS n FROM released GROUP BY discount_id) c WHERE x.id = c.discount_id;
  SELECT * INTO v_disc FROM public.pricing_discount_for(p_org, p_plan_code, p_cycle, v_list, p_discount_code);
  IF v_sub.id IS NULL THEN
    INSERT INTO public.org_subscriptions (org_id, plan_tier, plan_version_id, included_seats, additional_seats, status, billing_cycle,
      contracted_base_price_cents, contracted_additional_seat_price_cents, contracted_currency, contracted_annual_seat_months)
    VALUES (p_org, v_plan.tier, v_plan.version_id, v_plan.included_seats, 0, 'pending_payment', p_cycle,
      v_list, v_plan.seat, 'INR', coalesce(v_months, 10))
    RETURNING id INTO v_sub_id;
  ELSE
    v_sub_id := v_sub.id;
    UPDATE public.org_subscriptions SET plan_tier = v_plan.tier, plan_version_id = v_plan.version_id, included_seats = v_plan.included_seats,
      billing_cycle = p_cycle, contracted_base_price_cents = v_list, contracted_additional_seat_price_cents = v_plan.seat,
      contracted_annual_seat_months = coalesce(v_months, 10), updated_at = now()
     WHERE id = v_sub_id AND status NOT IN ('active', 'past_due');
  END IF;
  -- The discount stays with the subscription for later renewals (repeating / forever); 'once' ends here.
  UPDATE public.org_subscriptions
     SET discount_id = CASE WHEN v_disc.discount_id IS NOT NULL AND v_disc.duration <> 'once' THEN v_disc.discount_id END,
         discount_periods_left = CASE WHEN v_disc.duration = 'repeating' THEN greatest(v_disc.periods - 1, 0) END
   WHERE id = v_sub_id;
  v_subtotal := v_list - coalesce(v_disc.discount_cents, 0);
  IF v_subtotal < 100 THEN RAISE EXCEPTION 'billing: a discount cannot bring the invoice below ₹1' USING ERRCODE = 'check_violation'; END IF;
  INSERT INTO public.org_subscription_invoices (org_id, subscription_id, invoice_number, currency, amount_cents, subtotal_cents, tax_cents,
    status, due_date, invoice_type, plan_version_id, billing_cycle, issued_by_profile, discount_id, discount_cents)
  VALUES (p_org, v_sub_id, public.billing_invoice_number('PLAN', p_org), 'INR', v_subtotal + public.billing_gst_cents(v_subtotal), v_subtotal,
    public.billing_gst_cents(v_subtotal), 'issued', now() + INTERVAL '7 days', 'subscription', v_plan.version_id, p_cycle, p_actor_profile,
    v_disc.discount_id, coalesce(v_disc.discount_cents, 0))
  RETURNING id INTO v_inv;
  IF v_disc.discount_id IS NOT NULL THEN
    INSERT INTO public.pricing_discount_redemptions (discount_id, org_id, invoice_id, amount_cents) VALUES (v_disc.discount_id, p_org, v_inv, v_disc.discount_cents);
    UPDATE public.pricing_discounts SET redeemed_count = redeemed_count + 1, updated_at = now() WHERE id = v_disc.discount_id;
  END IF;
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_profile_id, action, target_type, target_id, metadata)
  VALUES (p_org, 'member', p_actor_profile, 'billing.invoice_issued', 'org_subscription_invoices', v_inv::text,
    jsonb_build_object('type', 'subscription', 'plan', p_plan_code, 'cycle', p_cycle, 'subtotal_cents', v_subtotal,
                       'discount_cents', coalesce(v_disc.discount_cents, 0)));
  RETURN v_inv;
END;
$$;
REVOKE ALL ON FUNCTION public.billing_issue_plan_invoice(UUID, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_issue_plan_invoice(UUID, TEXT, TEXT, UUID, TEXT) TO service_role;

-- Extra users on annual plans: the contracted months (was a fixed 10).
CREATE OR REPLACE FUNCTION public.billing_issue_seat_invoice(p_org UUID, p_seats INT, p_actor_profile UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_sub RECORD; v_cycle_price BIGINT; v_ratio NUMERIC; v_subtotal BIGINT; v_inv UUID;
BEGIN
  IF p_seats IS NULL OR p_seats < 1 OR p_seats > 500 THEN RAISE EXCEPTION 'billing: seats must be between 1 and 500' USING ERRCODE = 'check_violation'; END IF;
  SELECT * INTO v_sub FROM public.org_subscriptions WHERE org_id = p_org FOR UPDATE;
  IF v_sub.id IS NULL OR v_sub.status <> 'active' OR v_sub.current_period_end IS NULL OR v_sub.current_period_end <= now() THEN
    RAISE EXCEPTION 'billing: seats can be added to an active plan only' USING ERRCODE = 'check_violation';
  END IF;
  IF coalesce(v_sub.contracted_additional_seat_price_cents, 0) <= 0 THEN
    RAISE EXCEPTION 'billing: this plan has no seat price; contact us to add seats' USING ERRCODE = 'check_violation';
  END IF;
  v_cycle_price := ceil(v_sub.contracted_additional_seat_price_cents * CASE WHEN v_sub.billing_cycle = 'annual' THEN v_sub.contracted_annual_seat_months ELSE 1 END)::bigint;
  v_ratio := LEAST(1, GREATEST(0,
    extract(epoch FROM (v_sub.current_period_end - now())) / NULLIF(extract(epoch FROM (v_sub.current_period_end - coalesce(v_sub.current_period_start, now() - INTERVAL '1 month'))), 0)));
  v_subtotal := GREATEST(100, ceil(p_seats * v_cycle_price * coalesce(v_ratio, 1))::bigint);
  INSERT INTO public.org_subscription_invoices (org_id, subscription_id, invoice_number, currency, amount_cents, subtotal_cents, tax_cents,
    status, due_date, invoice_type, seat_quantity, unit_price_cents, billing_cycle, issued_by_profile)
  VALUES (p_org, v_sub.id, public.billing_invoice_number('SEAT', p_org), 'INR', v_subtotal + public.billing_gst_cents(v_subtotal), v_subtotal,
    public.billing_gst_cents(v_subtotal), 'issued', now() + INTERVAL '7 days', 'additional_seats', p_seats, v_cycle_price, v_sub.billing_cycle, p_actor_profile)
  RETURNING id INTO v_inv;
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_profile_id, action, target_type, target_id, metadata)
  VALUES (p_org, 'member', p_actor_profile, 'billing.invoice_issued', 'org_subscription_invoices', v_inv::text,
    jsonb_build_object('type', 'additional_seats', 'seats', p_seats, 'subtotal_cents', v_subtotal));
  RETURN v_inv;
END;
$$;

-- Renewals: contracted months for annual extra users, and a repeating / forever discount keeps applying.
CREATE OR REPLACE FUNCTION public.billing_issue_renewal_invoice(p_org UUID, p_actor_profile UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_sub RECORD; v_list BIGINT; v_off BIGINT := 0; v_subtotal BIGINT; v_inv UUID; d RECORD;
BEGIN
  SELECT * INTO v_sub FROM public.org_subscriptions WHERE org_id = p_org FOR UPDATE;
  IF v_sub.id IS NULL OR v_sub.status NOT IN ('active', 'past_due') THEN
    RAISE EXCEPTION 'billing: only an active plan can be renewed' USING ERRCODE = 'check_violation';
  END IF;
  IF v_sub.current_period_end IS NOT NULL AND v_sub.current_period_end > now() + INTERVAL '15 days' THEN
    RAISE EXCEPTION 'billing: renewal opens 15 days before the period ends' USING ERRCODE = 'check_violation';
  END IF;
  SELECT id INTO v_inv FROM public.org_subscription_invoices
   WHERE org_id = p_org AND invoice_type = 'renewal' AND status = 'issued' ORDER BY created_at DESC LIMIT 1;
  IF v_inv IS NOT NULL THEN RETURN v_inv; END IF; -- one open renewal at a time
  v_list := coalesce(v_sub.contracted_base_price_cents, 0)
          + ceil(v_sub.additional_seats * coalesce(v_sub.contracted_additional_seat_price_cents, 0)
                 * CASE WHEN v_sub.billing_cycle = 'annual' THEN v_sub.contracted_annual_seat_months ELSE 1 END)::bigint;
  IF v_list <= 0 THEN RAISE EXCEPTION 'billing: this plan has no price; contact us to renew' USING ERRCODE = 'check_violation'; END IF;
  IF v_sub.discount_id IS NOT NULL AND (v_sub.discount_periods_left IS NULL OR v_sub.discount_periods_left > 0) THEN
    SELECT * INTO d FROM public.pricing_discounts WHERE id = v_sub.discount_id AND status <> 'archived';
    IF d.id IS NOT NULL THEN
      v_off := least(v_list - 100, CASE WHEN d.kind = 'percent' THEN floor(v_list * d.percent_off / 100)::bigint ELSE d.amount_off_cents END);
      v_off := greatest(v_off, 0);
      UPDATE public.org_subscriptions SET discount_periods_left = CASE WHEN discount_periods_left IS NULL THEN NULL ELSE discount_periods_left - 1 END
       WHERE id = v_sub.id;
    END IF;
  END IF;
  v_subtotal := v_list - v_off;
  INSERT INTO public.org_subscription_invoices (org_id, subscription_id, invoice_number, currency, amount_cents, subtotal_cents, tax_cents,
    status, due_date, invoice_type, plan_version_id, billing_cycle, issued_by_profile, discount_id, discount_cents)
  VALUES (p_org, v_sub.id, public.billing_invoice_number('RENEW', p_org), coalesce(v_sub.contracted_currency, 'INR'),
    v_subtotal + public.billing_gst_cents(v_subtotal), v_subtotal, public.billing_gst_cents(v_subtotal), 'issued',
    coalesce(v_sub.current_period_end, now() + INTERVAL '7 days'), 'renewal', v_sub.plan_version_id, v_sub.billing_cycle, p_actor_profile,
    CASE WHEN v_off > 0 THEN v_sub.discount_id END, v_off)
  RETURNING id INTO v_inv;
  IF v_off > 0 THEN
    INSERT INTO public.pricing_discount_redemptions (discount_id, org_id, invoice_id, amount_cents) VALUES (v_sub.discount_id, p_org, v_inv, v_off);
  END IF;
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_profile_id, action, target_type, target_id, metadata)
  VALUES (p_org, 'member', p_actor_profile, 'billing.invoice_issued', 'org_subscription_invoices', v_inv::text,
    jsonb_build_object('type', 'renewal', 'subtotal_cents', v_subtotal, 'discount_cents', v_off));
  RETURN v_inv;
END;
$$;

-- ── 7. Website set-up of the existing catalogue (no prices change) ───────────────────────────────
-- The developer tiers from the website become catalogue plans priced "talk to us" (quote) until the Platform
-- Owner sets amounts. Their codes and tiers are their own (never free/starter/growth/enterprise), so workspace
-- provisioning by tier is unchanged; the agency plan is shown; the older "leads" plan is kept for billing but not shown.
INSERT INTO public.subscription_plans (code, name, target_org_type, tier, description, public_visible, display_order, highlight_label, audience, limits_label, cta_label, website_features)
VALUES
  ('pilot', '90-Day Paid Pilot', 'developer', 'pilot', 'One live project, set up with you, with a target agreed up front.', true, 10, NULL,
   'Prove it on one live project before you commit', '1 project · your sales team', 'Talk to us',
   '[{"text":"Set up with you: inventory, lead sources, routing and training"},{"text":"A success target agreed up front"},{"text":"Everything in Growth for one project"},{"text":"Moves straight into Growth or Pro, with all your data"}]'),
  ('growth_plan', 'Growth', 'developer', 'growth_plan', 'For developers selling one or two live projects.', true, 20, 'Recommended',
   'Developers selling one or two live projects', '2 projects · 15 seats', 'Book a demo',
   '[{"text":"Live plot and flat inventory with holds and bookings"},{"text":"1-tap calling desk with callbacks and the last notes on screen"},{"text":"Cost sheets with PLC, loaded from live units"},{"text":"Zero-login channel-partner links with timestamped receipts"},{"text":"Routing, fair rotation, follow-up reminders and escalation"},{"text":"Website forms, CSV and API; Meta and Google lead forms when connected"},{"text":"Reports with date ranges and MIS export"}]'),
  ('pro', 'Pro Multi-Project', 'developer', 'pro', 'For developers running several projects and teams.', true, 30, NULL,
   'Developers running several projects and teams', '4 projects · 25 seats', 'Talk to us',
   '[{"text":"Everything in Growth"},{"text":"Teams with their own leaders and projects"},{"text":"Share projects with partner agencies and review their registrations"},{"text":"Performance, leaderboards and rewards"},{"text":"Interactive plot maps linked to inventory (per project)"}]'),
  ('archive', 'Archive Hold', 'developer', 'archive', 'Between launches: every record kept, read-only.', true, 40, NULL,
   'Projects sold out, next launch not yet live', 'Between launches', 'Talk to us',
   '[{"text":"Every lead, booking and document kept, read-only"},{"text":"Full workspace export at any time"},{"text":"Switch back to Growth or Pro when the next project launches"}]')
ON CONFLICT (code) DO NOTHING;
INSERT INTO public.subscription_plan_versions (plan_id, version_number, is_current, included_seats, max_projects, pricing_model, annual_pricing, change_note)
SELECT p.id, 1, true, s.seats, s.projects, 'quote', 'none', 'Created as "talk to us"; set prices in Console → Pricing.'
  FROM public.subscription_plans p
  JOIN (VALUES ('pilot', 15, 1), ('growth_plan', 15, 2), ('pro', 25, 4), ('archive', 1, NULL::int)) AS s(code, seats, projects) ON s.code = p.code
 WHERE NOT EXISTS (SELECT 1 FROM public.subscription_plan_versions v WHERE v.plan_id = p.id);
UPDATE public.subscription_plans SET public_visible = true, display_order = 90, audience = 'Channel-partner agencies and brokerages', cta_label = 'Talk to us',
       website_features = '[{"text":"Every lead source in one inbox"},{"text":"Follow-up reminders"},{"text":"Register buyers with partner developers"},{"text":"Your own independent workspace — your leads stay yours"}]'
 WHERE code = 'agencies' AND website_features = '[]'::jsonb;
-- Existing versions: their price is "package" (base includes the seats, extra seats charged) or "quote" when unpriced.
UPDATE public.subscription_plan_versions SET pricing_model = 'quote', annual_pricing = 'none'
 WHERE base_price_monthly_cents = 0 AND base_price_annual_cents = 0 AND pricing_model = 'package';

COMMIT;
