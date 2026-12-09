-- 20260133_billing_plan_requests.sql — choosing a plan is a REQUEST until the money (or the RE team) says yes.
--
-- Bug: billing_issue_plan_invoice rewrote plan_tier / plan_version_id / included_seats on a trial, expired or
-- cancelled subscription the moment someone clicked "Choose this plan" — before any payment — so a trial could
-- switch to a bigger plan's limits for free, and an unpaid invoice changed entitlements.
--
-- Now:
--   * Issuing a plan invoice records a pending request on the subscription (pending_plan_version_id,
--     pending_billing_cycle, pending_invoice_id) and leaves the current plan, seats and limits exactly as they are.
--     A brand-new workspace (no subscription row) still gets a 'pending_payment' row: it has no limits to keep.
--   * Only one open plan request at a time: choosing again replaces the earlier unpaid invoice (voided, discount
--     given back), so there are never two unpaid plan invoices; the page asks to cancel first.
--   * The plan changes only when the invoice is paid (billing_settle_payment, unchanged — it applies the
--     invoice's plan) or when RE staff approve it (billing_staff_decide_plan_request, below).
--   * Owners/admins can cancel their own open request (billing_cancel_plan_request).
--   * Whenever a plan invoice leaves 'issued' (paid, void, cancelled), the request is cleared by trigger.

ALTER TABLE public.org_subscriptions
  ADD COLUMN IF NOT EXISTS pending_plan_version_id UUID REFERENCES public.subscription_plan_versions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pending_billing_cycle TEXT CHECK (pending_billing_cycle IS NULL OR pending_billing_cycle IN ('monthly', 'annual')),
  ADD COLUMN IF NOT EXISTS pending_invoice_id UUID REFERENCES public.org_subscription_invoices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pending_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pending_requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_org_subscriptions_pending_invoice ON public.org_subscriptions (pending_invoice_id) WHERE pending_invoice_id IS NOT NULL;

-- Existing open plan invoices become requests, so the Console can act on them straight away.
UPDATE public.org_subscriptions s
   SET pending_invoice_id = i.id, pending_plan_version_id = i.plan_version_id, pending_billing_cycle = i.billing_cycle,
       pending_requested_at = i.created_at, pending_requested_by = i.issued_by_profile
  FROM (SELECT DISTINCT ON (org_id) * FROM public.org_subscription_invoices
         WHERE invoice_type = 'subscription' AND status = 'issued' ORDER BY org_id, created_at DESC) i
 WHERE s.org_id = i.org_id AND s.pending_invoice_id IS NULL;

-- Void an open plan invoice and give back a discount it used. Internal helper.
CREATE OR REPLACE FUNCTION public.billing_void_plan_invoice(p_inv UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_disc UUID;
BEGIN
  UPDATE public.org_subscription_invoices SET status = 'void', updated_at = now() WHERE id = p_inv AND status = 'issued';
  DELETE FROM public.pricing_discount_redemptions WHERE invoice_id = p_inv RETURNING discount_id INTO v_disc;
  IF v_disc IS NOT NULL THEN
    UPDATE public.pricing_discounts SET redeemed_count = greatest(redeemed_count - 1, 0), updated_at = now() WHERE id = v_disc;
  END IF;
  UPDATE public.payment_attempts SET status = 'superseded', updated_at = now() WHERE invoice_id = p_inv AND status IN ('created', 'pending');
END;
$$;
REVOKE ALL ON FUNCTION public.billing_void_plan_invoice(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_void_plan_invoice(UUID) TO service_role;

-- Plan invoices: a request, never an entitlement change.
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
  -- One open plan request at a time: a new choice replaces the earlier unpaid one (voided, discount given back),
  -- so there are never two unpaid plan invoices. A payment already being confirmed blocks the replacement.
  IF EXISTS (SELECT 1 FROM public.payment_attempts a JOIN public.org_subscription_invoices i ON i.id = a.invoice_id
              WHERE i.org_id = p_org AND i.invoice_type = 'subscription' AND i.status = 'issued' AND a.status = 'pending') THEN
    RAISE EXCEPTION 'billing: a payment for your open plan request is being confirmed; try again in a few minutes' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM public.billing_void_plan_invoice(i.id) FROM public.org_subscription_invoices i
    WHERE i.org_id = p_org AND i.invoice_type = 'subscription' AND i.status = 'issued';
  SELECT * INTO v_disc FROM public.pricing_discount_for(p_org, p_plan_code, p_cycle, v_list, p_discount_code);
  IF v_sub.id IS NULL THEN
    -- No subscription yet: nothing to protect. The row waits for payment with the requested plan's terms.
    INSERT INTO public.org_subscriptions (org_id, plan_tier, plan_version_id, included_seats, additional_seats, status, billing_cycle,
      contracted_base_price_cents, contracted_additional_seat_price_cents, contracted_currency, contracted_annual_seat_months)
    VALUES (p_org, v_plan.tier, v_plan.version_id, v_plan.included_seats, 0, 'pending_payment', p_cycle,
      v_list, v_plan.seat, 'INR', coalesce(v_months, 10))
    RETURNING id INTO v_sub_id;
  ELSE
    v_sub_id := v_sub.id; -- plan, seats, limits and status stay exactly as they are
  END IF;
  -- The discount stays with the subscription for later renewals (repeating / forever); 'once' ends here.
  -- (Billing bookkeeping only — it grants nothing until the plan is paid or approved.)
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
  UPDATE public.org_subscriptions
     SET pending_plan_version_id = v_plan.version_id, pending_billing_cycle = p_cycle, pending_invoice_id = v_inv,
         pending_requested_at = now(), pending_requested_by = p_actor_profile, updated_at = now()
   WHERE id = v_sub_id;
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_profile_id, action, target_type, target_id, metadata)
  VALUES (p_org, 'member', p_actor_profile, 'billing.plan_requested', 'org_subscription_invoices', v_inv::text,
    jsonb_build_object('type', 'subscription', 'plan', p_plan_code, 'cycle', p_cycle, 'subtotal_cents', v_subtotal,
                       'discount_cents', coalesce(v_disc.discount_cents, 0)));
  RETURN v_inv;
END;
$$;
REVOKE ALL ON FUNCTION public.billing_issue_plan_invoice(UUID, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_issue_plan_invoice(UUID, TEXT, TEXT, UUID, TEXT) TO service_role;

-- Owner/admin cancels their open request (the API checks the role). The plan stays as it is.
CREATE OR REPLACE FUNCTION public.billing_cancel_plan_request(p_org UUID, p_actor_profile UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_sub RECORD;
BEGIN
  SELECT * INTO v_sub FROM public.org_subscriptions WHERE org_id = p_org FOR UPDATE;
  IF v_sub.pending_invoice_id IS NULL THEN RAISE EXCEPTION 'billing: there is no open plan request' USING ERRCODE = 'check_violation'; END IF;
  PERFORM 1 FROM public.org_subscription_invoices WHERE id = v_sub.pending_invoice_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.payment_attempts WHERE invoice_id = v_sub.pending_invoice_id AND status = 'pending') THEN
    RAISE EXCEPTION 'billing: a payment for this request is being confirmed; try again in a few minutes' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM public.billing_void_plan_invoice(v_sub.pending_invoice_id);
  UPDATE public.org_subscriptions SET pending_plan_version_id = NULL, pending_billing_cycle = NULL, pending_invoice_id = NULL,
         pending_requested_at = NULL, pending_requested_by = NULL, updated_at = now() WHERE id = v_sub.id;
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_profile_id, action, target_type, target_id, metadata)
  VALUES (p_org, 'member', p_actor_profile, 'billing.plan_request_cancelled', 'org_subscription_invoices', v_sub.pending_invoice_id::text, '{}'::jsonb);
  RETURN v_sub.pending_invoice_id;
END;
$$;
REVOKE ALL ON FUNCTION public.billing_cancel_plan_request(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_cancel_plan_request(UUID, UUID) TO service_role;

-- RE staff decide a request (the API checks super_admin / finance_admin with MFA):
--   'paid'   — payment received outside the gateway (bank transfer, cheque): records it, marks the invoice paid
--              and activates the requested plan. p_reference (bank/UTR ref) is required.
--   'credit' — activate the requested plan now; the invoice stays Due.
--   'reject' — void the invoice and clear the request; the plan stays as it is.
-- Only 'paid' and 'credit' change the active plan, seats or limits. Every decision is in both audit logs.
CREATE OR REPLACE FUNCTION public.billing_staff_decide_plan_request(p_invoice UUID, p_staff_user UUID, p_decision TEXT, p_reference TEXT DEFAULT NULL, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_inv RECORD; v_sub RECORD; v_plan RECORD; v_role public.platform_role; v_end TIMESTAMPTZ; v_ref TEXT;
BEGIN
  SELECT role INTO v_role FROM public.platform_users WHERE user_id = p_staff_user AND is_active;
  IF v_role IS NULL OR v_role NOT IN ('super_admin', 'finance_admin') THEN
    RAISE EXCEPTION 'billing: only the Platform Owner or finance can decide plan requests' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_decision NOT IN ('paid', 'credit', 'reject') THEN RAISE EXCEPTION 'billing: unknown decision' USING ERRCODE = 'check_violation'; END IF;
  SELECT * INTO v_inv FROM public.org_subscription_invoices WHERE id = p_invoice FOR UPDATE;
  IF v_inv.id IS NULL OR v_inv.invoice_type <> 'subscription' THEN RAISE EXCEPTION 'billing: no such plan request' USING ERRCODE = 'no_data_found'; END IF;
  IF v_inv.status <> 'issued' THEN RAISE EXCEPTION 'billing: this request is already %', v_inv.status USING ERRCODE = 'check_violation'; END IF;
  SELECT * INTO v_sub FROM public.org_subscriptions WHERE id = v_inv.subscription_id FOR UPDATE;
  IF v_sub.pending_invoice_id IS DISTINCT FROM v_inv.id THEN
    RAISE EXCEPTION 'billing: this invoice is no longer the open plan request' USING ERRCODE = 'check_violation';
  END IF;

  IF p_decision = 'reject' THEN
    PERFORM public.billing_void_plan_invoice(v_inv.id);
  ELSE
    IF p_decision = 'paid' THEN
      IF coalesce(btrim(p_reference), '') = '' THEN RAISE EXCEPTION 'billing: a payment reference is required' USING ERRCODE = 'check_violation'; END IF;
      v_ref := 'manual:' || btrim(p_reference);
      INSERT INTO public.org_subscription_payments (payment_reference, invoice_id, subscription_id, org_id, amount_cents, currency, verified_by, verified_at, method)
      VALUES (v_ref, v_inv.id, v_sub.id, v_inv.org_id, v_inv.amount_cents, v_inv.currency, p_staff_user, now(), 'manual');
      UPDATE public.org_subscription_invoices SET status = 'paid', paid_at = now(), payment_reference = v_ref, updated_at = now() WHERE id = v_inv.id;
      UPDATE public.payment_attempts SET status = 'superseded', updated_at = now() WHERE invoice_id = v_inv.id AND status IN ('created', 'pending');
    END IF;
    SELECT p.tier, v.included_seats, v.additional_seat_price_cents, v.annual_seat_months
      INTO v_plan FROM public.subscription_plan_versions v JOIN public.subscription_plans p ON p.id = v.plan_id WHERE v.id = v_inv.plan_version_id;
    v_end := now() + CASE WHEN v_inv.billing_cycle = 'annual' THEN INTERVAL '1 year' ELSE INTERVAL '1 month' END;
    UPDATE public.org_subscriptions SET
      status = 'active', plan_version_id = v_inv.plan_version_id, plan_tier = v_plan.tier, included_seats = v_plan.included_seats,
      billing_cycle = v_inv.billing_cycle, current_period_start = now(), current_period_end = v_end,
      contracted_base_price_cents = v_inv.subtotal_cents, contracted_additional_seat_price_cents = v_plan.additional_seat_price_cents,
      contracted_annual_seat_months = coalesce(v_plan.annual_seat_months, contracted_annual_seat_months),
      contracted_currency = v_inv.currency, payment_verified_at = CASE WHEN p_decision = 'paid' THEN now() ELSE payment_verified_at END,
      payment_verified_by = CASE WHEN p_decision = 'paid' THEN p_staff_user ELSE payment_verified_by END,
      payment_reference = CASE WHEN p_decision = 'paid' THEN v_ref ELSE payment_reference END,
      payment_amount_cents = CASE WHEN p_decision = 'paid' THEN v_inv.amount_cents ELSE payment_amount_cents END,
      activated_at = coalesce(activated_at, now()),
      outage_grace_until = NULL, updated_at = now()
    WHERE id = v_sub.id;
    -- A billing hold is lifted by the existing trigger when the status becomes 'active' (billing_release_hold).
  END IF;

  UPDATE public.org_subscriptions SET pending_plan_version_id = NULL, pending_billing_cycle = NULL, pending_invoice_id = NULL,
         pending_requested_at = NULL, pending_requested_by = NULL, updated_at = now() WHERE id = v_sub.id;
  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_label, action, target_type, target_id, metadata)
  VALUES (v_inv.org_id, 'platform', 'RE billing team', 'billing.plan_request_' || p_decision, 'org_subscription_invoices', v_inv.id::text,
    jsonb_build_object('invoice_number', v_inv.invoice_number, 'note', nullif(btrim(coalesce(p_note, '')), '')));
  INSERT INTO public.platform_audit_logs (actor_user_id, actor_role, action, target_entity_type, target_entity_id, metadata)
  VALUES (p_staff_user, v_role, 'billing.plan_request_' || p_decision, 'invoice', v_inv.id,
    jsonb_build_object('org_id', v_inv.org_id, 'invoice_number', v_inv.invoice_number, 'reference', p_reference, 'note', p_note));
  RETURN jsonb_build_object('decision', p_decision, 'org_id', v_inv.org_id, 'invoice_id', v_inv.id, 'invoice_number', v_inv.invoice_number);
END;
$$;
REVOKE ALL ON FUNCTION public.billing_staff_decide_plan_request(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_staff_decide_plan_request(UUID, UUID, TEXT, TEXT, TEXT) TO service_role;

-- A plan invoice that stops being open (paid through the gateway, voided, cancelled) closes its request.
CREATE OR REPLACE FUNCTION public.billing_clear_plan_request()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  UPDATE public.org_subscriptions SET pending_plan_version_id = NULL, pending_billing_cycle = NULL, pending_invoice_id = NULL,
         pending_requested_at = NULL, pending_requested_by = NULL, updated_at = now()
   WHERE pending_invoice_id = NEW.id;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.billing_clear_plan_request() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_clear_plan_request() TO service_role;
DROP TRIGGER IF EXISTS trg_billing_clear_plan_request ON public.org_subscription_invoices;
CREATE TRIGGER trg_billing_clear_plan_request AFTER UPDATE OF status ON public.org_subscription_invoices
  FOR EACH ROW WHEN (OLD.status = 'issued' AND NEW.status <> 'issued' AND NEW.invoice_type = 'subscription')
  EXECUTE FUNCTION public.billing_clear_plan_request();
