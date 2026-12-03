-- 20260126_pricing_setup_waiver.sql — Console → Pricing: a plan's one-time setup fee can be waived on annual billing
-- (e.g. "₹15,000 setup, waived on annual"). Display only, like the setup fee itself (invoiced separately); stored per
-- version so it is versioned with the price. save_plan_version() saves the new field; nothing else changes.
BEGIN;
ALTER TABLE public.subscription_plan_versions ADD COLUMN IF NOT EXISTS setup_fee_waived_annual BOOLEAN NOT NULL DEFAULT false;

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
    pricing_model, min_users, annual_pricing, annual_value, annual_seat_months, setup_fee_cents, setup_fee_waived_annual, change_note, created_by)
  VALUES (p_plan_id, v_next, true, (v->>'included_seats')::int, nullif(v->>'max_projects', '')::int, nullif(v->>'max_inventory_units', '')::int,
    nullif(v->>'max_leads', '')::int, nullif(v->>'trial_days', '')::int, 'INR', (v->>'monthly_cents')::bigint, (v->>'annual_cents')::bigint,
    (v->>'seat_cents')::bigint, coalesce(v->'features', '[]'::jsonb), v->>'pricing_model', nullif(v->>'min_users', '')::int,
    v->>'annual_pricing', nullif(v->>'annual_value', '')::numeric, coalesce(nullif(v->>'annual_seat_months', '')::numeric, 10),
    coalesce(nullif(v->>'setup_fee_cents', '')::bigint, 0), coalesce((v->>'setup_fee_waived_annual')::boolean, false),
    nullif(v->>'change_note', ''), p_actor)
  RETURNING id INTO v_id;
  UPDATE public.subscription_plans SET updated_at = now(), updated_by = p_actor WHERE id = p_plan_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.save_plan_version(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_plan_version(UUID, UUID, JSONB) TO service_role;

COMMIT;
