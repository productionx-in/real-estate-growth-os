-- 20260120_unit_holds_bookings_sync.sql
-- One source of truth for holds and bookings (revision brief P0.2).
--
-- Before: putting a unit On Hold or Booked only changed inventory_items.status. A unit booked from On Hold (or by a
-- bare status change) had no bookings row, so Projects showed "1 booked" while Home, Bookings & holds and the
-- Analytics funnel showed 0.
--
-- After:
--   * public.unit_holds — every hold is a record linked to a lead, with its expiry. A partial unique index allows only
--     one active hold per unit, so two people can't hold the same plot at the same moment.
--   * public.hold_unit_atomic()  — locks the unit, checks it is Available and the lead is in the same workspace,
--     records the hold (24/48 h from Settings → Inventory, 48 h when not set) and moves the unit to On Hold.
--   * public.book_unit_atomic()  — locks the unit, creates the bookings row (token amount and reference, buyer,
--     approver), marks the unit Booked, converts any active hold or blocking, and moves the lead to Booked — in one
--     transaction. Booking number generated here, unique per workspace.
--   * transition_inventory_status_atomic() no longer moves a unit to On Hold or Booked by itself; releasing a hold,
--     cancelling a booking (back to Available) or ending a blocking closes the matching record, so counts never drift.
--   * release_expired_holds() also closes the hold record; the 2-hour warning (20260116) is unchanged.
--   * reconcile_unit_records(): every unit Booked or Sold without a live booking gets one (source 'reconciled'), linked
--     to its lead only when exactly one lead is linked to the unit; every unit On Hold gets its hold record. Run once
--     here for existing data and by demo seeding. Reconciled bookings earn no performance revenue.
-- All new objects are service-role only (RLS on, no anon/authenticated grants); the API authorises callers first.

BEGIN;

-- ── Bookings: approver, token reference, provenance; a reconciled booking may lack its buyer ─────────────────────────
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS token_reference TEXT CHECK (token_reference IS NULL OR char_length(token_reference) <= 120);
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'partner', 'reconciled'));
ALTER TABLE public.bookings ALTER COLUMN lead_id DROP NOT NULL;
DO $$ BEGIN
  ALTER TABLE public.bookings ADD CONSTRAINT bookings_lead_required CHECK (lead_id IS NOT NULL OR source = 'reconciled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS idx_bookings_approved_by ON public.bookings (approved_by);
-- At most one live booking per unit.
CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_live_unit ON public.bookings (inventory_id)
  WHERE status IN ('draft', 'confirmed', 'agreement_signed', 'registered');

-- ── Holds ────────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.unit_holds (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  project_id    UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  inventory_id  UUID NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  lead_id       UUID REFERENCES public.leads_all(id) ON DELETE SET NULL,
  held_by       UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'released', 'expired', 'converted')),
  source        TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'reconciled')),
  expires_at    TIMESTAMPTZ,
  note          TEXT CHECK (note IS NULL OR char_length(note) <= 500),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at     TIMESTAMPTZ,
  CHECK (lead_id IS NOT NULL OR source = 'reconciled')
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_unit_holds_active ON public.unit_holds (inventory_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_unit_holds_org ON public.unit_holds (org_id, status);
CREATE INDEX IF NOT EXISTS idx_unit_holds_lead ON public.unit_holds (lead_id);
CREATE INDEX IF NOT EXISTS idx_unit_holds_project ON public.unit_holds (project_id);
CREATE INDEX IF NOT EXISTS idx_unit_holds_held_by ON public.unit_holds (held_by);
ALTER TABLE public.unit_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.unit_holds FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.unit_holds TO service_role;

-- ── Helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────────
-- The actor must be an active member who may change sales records.
CREATE OR REPLACE FUNCTION public.sales_actor_role(p_org UUID, p_actor UUID)
RETURNS public.member_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT m.role FROM public.org_members m
   WHERE m.org_id = p_org AND m.profile_id = p_actor AND m.status = 'active'
     AND m.role IN ('owner', 'admin', 'manager', 'team_lead', 'sales_exec', 'post_sales')
$$;
REVOKE ALL ON FUNCTION public.sales_actor_role(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- ── Hold a unit for a lead ───────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.hold_unit_atomic(p_inventory_id UUID, p_lead_id UUID, p_actor UUID, p_hours INTEGER DEFAULT NULL, p_note TEXT DEFAULT NULL)
RETURNS public.unit_holds LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  u public.inventory_items;
  h public.unit_holds;
  v_hours INTEGER;
BEGIN
  SELECT * INTO u FROM public.inventory_items WHERE id = p_inventory_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'hold: unit not found' USING ERRCODE = 'no_data_found'; END IF;
  IF public.sales_actor_role(u.org_id, p_actor) IS NULL THEN
    RAISE EXCEPTION 'hold: you cannot hold units in this workspace' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF u.status <> 'available' THEN
    RAISE EXCEPTION 'hold: unit % is %, not available', u.unit_number, u.status USING ERRCODE = 'check_violation';
  END IF;
  IF p_lead_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.leads_all l WHERE l.id = p_lead_id AND l.org_id = u.org_id AND l.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'hold: choose the buyer (lead) this unit is held for' USING ERRCODE = 'check_violation';
  END IF;

  v_hours := p_hours;
  IF v_hours IS NULL THEN
    SELECT CASE WHEN jsonb_typeof(s.inventory -> 'holdHours') = 'number' AND (s.inventory ->> 'holdHours')::numeric BETWEEN 1 AND 720
                THEN (s.inventory ->> 'holdHours')::numeric::integer END
      INTO v_hours FROM public.org_settings s WHERE s.org_id = u.org_id;
  END IF;
  v_hours := greatest(1, least(coalesce(v_hours, 48), 720));

  INSERT INTO public.unit_holds (org_id, project_id, inventory_id, lead_id, held_by, expires_at, note)
  VALUES (u.org_id, u.project_id, u.id, p_lead_id, p_actor, now() + make_interval(hours => v_hours), nullif(btrim(coalesce(p_note, '')), ''))
  RETURNING * INTO h;

  -- Status first (the hold-expiry trigger runs on the change), then this hold's own expiry.
  UPDATE public.inventory_items SET status = 'on_hold', updated_at = now() WHERE id = u.id;
  UPDATE public.inventory_items SET held_until = h.expires_at, hold_warned_at = NULL WHERE id = u.id;
  INSERT INTO public.inventory_status_history (inventory_id, org_id, previous_status, new_status, changed_by, reason, metadata)
  VALUES (u.id, u.org_id, u.status, 'on_hold', p_actor, coalesce(h.note, 'Held for a buyer'),
          jsonb_build_object('hold_id', h.id, 'lead_id', p_lead_id, 'expires_at', h.expires_at));
  RETURN h;
END $$;
REVOKE ALL ON FUNCTION public.hold_unit_atomic(UUID, UUID, UUID, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hold_unit_atomic(UUID, UUID, UUID, INTEGER, TEXT) TO service_role;

-- ── Book a unit for a lead ───────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.book_unit_atomic(
  p_inventory_id UUID, p_lead_id UUID, p_actor UUID,
  p_base_price NUMERIC, p_additional NUMERIC DEFAULT 0, p_token_amount NUMERIC DEFAULT 0, p_token_reference TEXT DEFAULT NULL,
  p_payment_plan TEXT DEFAULT 'construction_linked', p_remarks TEXT DEFAULT NULL, p_channel_partner_id UUID DEFAULT NULL,
  p_source TEXT DEFAULT 'app')
RETURNS public.bookings LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  u public.inventory_items;
  b public.bookings;
  v_blocking UUID;
  v_number TEXT;
  v_try INTEGER := 0;
BEGIN
  SELECT * INTO u FROM public.inventory_items WHERE id = p_inventory_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'book: unit not found' USING ERRCODE = 'no_data_found'; END IF;
  IF public.sales_actor_role(u.org_id, p_actor) IS NULL THEN
    RAISE EXCEPTION 'book: you cannot book units in this workspace' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF u.status NOT IN ('available', 'on_hold', 'blocked') THEN
    RAISE EXCEPTION 'book: unit % is %, it can''t be booked', u.unit_number, u.status USING ERRCODE = 'check_violation';
  END IF;
  IF p_lead_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.leads_all l WHERE l.id = p_lead_id AND l.org_id = u.org_id AND l.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'book: choose the buyer (lead) this unit is booked for' USING ERRCODE = 'check_violation';
  END IF;
  -- A unit held or blocked for someone else can't be booked for this buyer without releasing it first.
  IF EXISTS (SELECT 1 FROM public.unit_holds h WHERE h.inventory_id = u.id AND h.status = 'active' AND h.lead_id IS DISTINCT FROM p_lead_id AND h.lead_id IS NOT NULL) THEN
    RAISE EXCEPTION 'book: unit % is on hold for another buyer; release the hold first', u.unit_number USING ERRCODE = 'check_violation';
  END IF;
  IF p_base_price IS NULL OR p_base_price < 0 OR coalesce(p_additional, 0) < 0 OR coalesce(p_token_amount, 0) < 0 THEN
    RAISE EXCEPTION 'book: amounts must be zero or more' USING ERRCODE = 'check_violation';
  END IF;
  IF p_channel_partner_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.channel_partners c WHERE c.id = p_channel_partner_id AND c.org_id = u.org_id) THEN
    RAISE EXCEPTION 'book: channel partner not found' USING ERRCODE = 'check_violation';
  END IF;

  SELECT bl.id INTO v_blocking FROM public.inventory_blockings bl
   WHERE bl.inventory_id = u.id AND bl.status = 'active' ORDER BY bl.created_at DESC LIMIT 1;

  LOOP
    v_try := v_try + 1;
    v_number := 'BK-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD') || '-' || lpad((floor(random() * 1000000))::int::text, 6, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.bookings x WHERE x.org_id = u.org_id AND x.booking_number = v_number) OR v_try > 8;
  END LOOP;

  INSERT INTO public.bookings (org_id, project_id, inventory_id, lead_id, blocking_id, channel_partner_id, booking_number, status,
                               base_price, additional_charges, total_amount, booking_amount_received, payment_plan, remarks,
                               approved_by, token_reference, source)
  VALUES (u.org_id, u.project_id, u.id, p_lead_id, v_blocking, p_channel_partner_id, v_number, 'confirmed',
          p_base_price, coalesce(p_additional, 0), p_base_price + coalesce(p_additional, 0), coalesce(p_token_amount, 0),
          CASE WHEN p_payment_plan IN ('construction_linked', 'time_linked', 'down_payment', 'custom') THEN p_payment_plan ELSE 'construction_linked' END,
          nullif(btrim(coalesce(p_remarks, '')), ''), p_actor, nullif(btrim(coalesce(p_token_reference, '')), ''),
          CASE WHEN p_source = 'partner' THEN 'partner' ELSE 'app' END)
  RETURNING * INTO b;

  UPDATE public.inventory_items SET status = 'booked', updated_at = now() WHERE id = u.id;
  UPDATE public.unit_holds SET status = 'converted', closed_at = now() WHERE inventory_id = u.id AND status = 'active';
  IF v_blocking IS NOT NULL THEN
    UPDATE public.inventory_blockings SET status = 'converted_to_booking', updated_at = now() WHERE id = v_blocking;
  END IF;
  UPDATE public.leads_all SET status = 'booked', updated_at = now() WHERE id = p_lead_id AND status <> 'booked';
  INSERT INTO public.inventory_status_history (inventory_id, org_id, previous_status, new_status, changed_by, reason, metadata)
  VALUES (u.id, u.org_id, u.status, 'booked', p_actor, 'Booked ' || b.booking_number,
          jsonb_build_object('booking_id', b.id, 'lead_id', p_lead_id, 'token_amount', b.booking_amount_received));
  RETURN b;
END $$;
REVOKE ALL ON FUNCTION public.book_unit_atomic(UUID, UUID, UUID, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.book_unit_atomic(UUID, UUID, UUID, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT) TO service_role;

-- ── Plain status changes: never On Hold or Booked; leaving a state closes its record ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.transition_inventory_status_atomic(
  p_inventory_id UUID,
  p_expected_status public.inventory_status,
  p_new_status public.inventory_status,
  p_changed_by UUID,
  p_reason TEXT DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (id UUID, org_id UUID, project_id UUID, unit_number TEXT, status public.inventory_status)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_current_status public.inventory_status;
  v_org_id UUID;
  v_project_id UUID;
  v_unit_number TEXT;
  v_is_valid_transition BOOLEAN := FALSE;
  v_actor_role public.member_role;
BEGIN
  IF p_changed_by IS NULL THEN
    RAISE EXCEPTION 'Actor profile ID (p_changed_by) is mandatory and cannot be null';
  END IF;

  SELECT inv.status, inv.org_id, inv.project_id, inv.unit_number
  INTO v_current_status, v_org_id, v_project_id, v_unit_number
  FROM public.inventory_items inv
  WHERE inv.id = p_inventory_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory unit % not found', p_inventory_id;
  END IF;

  IF v_current_status IS DISTINCT FROM p_expected_status THEN
    RAISE EXCEPTION 'Concurrent modification conflict: inventory status is %, expected %', v_current_status, p_expected_status;
  END IF;

  -- Holds and bookings carry a buyer and a record: they go through hold_unit_atomic / book_unit_atomic only.
  IF p_new_status IN ('on_hold', 'booked') THEN
    RAISE EXCEPTION 'Use hold_unit_atomic or book_unit_atomic to move a unit to %', p_new_status USING ERRCODE = 'check_violation';
  END IF;

  IF v_current_status = 'available' AND p_new_status = 'blocked' THEN
    v_is_valid_transition := TRUE;
  ELSIF v_current_status = 'on_hold' AND p_new_status = 'available' THEN
    v_is_valid_transition := TRUE;
  ELSIF v_current_status = 'booked' AND p_new_status IN ('available', 'sold') THEN
    v_is_valid_transition := TRUE;
  ELSIF v_current_status = 'blocked' AND p_new_status = 'available' THEN
    v_is_valid_transition := TRUE;
  END IF;

  IF NOT v_is_valid_transition THEN
    RAISE EXCEPTION 'Illegal status transition: cannot move from % to %', v_current_status, p_new_status;
  END IF;

  SELECT om.role INTO v_actor_role FROM public.org_members om
   WHERE om.org_id = v_org_id AND om.profile_id = p_changed_by AND om.status = 'active';
  IF v_actor_role IS NULL THEN
    RAISE EXCEPTION 'Permission denied: actor % is not a member of organisation %', p_changed_by, v_org_id;
  END IF;
  IF v_actor_role = 'readonly' THEN
    RAISE EXCEPTION 'Permission denied: readonly accounts cannot change inventory status';
  END IF;
  -- Cancelling a booking, selling, and blocking stay with managers and above (as before).
  IF (p_new_status IN ('sold', 'blocked') OR v_current_status = 'booked') AND v_actor_role NOT IN ('owner', 'admin', 'manager') THEN
    RAISE EXCEPTION 'Permission denied: this change requires manager, admin, or owner role (actor has %)', v_actor_role;
  END IF;

  UPDATE public.inventory_items SET status = p_new_status, updated_at = pg_catalog.now() WHERE public.inventory_items.id = p_inventory_id;

  -- Leaving a state closes its record, so holds, blockings and bookings always match the unit.
  IF v_current_status = 'on_hold' THEN
    UPDATE public.unit_holds h SET status = 'released', closed_at = now() WHERE h.inventory_id = p_inventory_id AND h.status = 'active';
  ELSIF v_current_status = 'blocked' THEN
    UPDATE public.inventory_blockings bl SET status = 'cancelled', updated_at = now() WHERE bl.inventory_id = p_inventory_id AND bl.status = 'active';
  ELSIF v_current_status = 'booked' AND p_new_status = 'available' THEN
    UPDATE public.bookings bk SET status = 'cancelled', updated_at = now()
     WHERE bk.inventory_id = p_inventory_id AND bk.status IN ('draft', 'confirmed', 'agreement_signed', 'registered');
  END IF;

  INSERT INTO public.inventory_status_history (inventory_id, org_id, previous_status, new_status, changed_by, reason, metadata, created_at)
  VALUES (p_inventory_id, v_org_id, v_current_status, p_new_status, p_changed_by, p_reason, p_metadata, pg_catalog.now());

  RETURN QUERY SELECT p_inventory_id, v_org_id, v_project_id, v_unit_number, p_new_status;
END;
$$;
REVOKE ALL ON FUNCTION public.transition_inventory_status_atomic(UUID, public.inventory_status, public.inventory_status, UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_inventory_status_atomic(UUID, public.inventory_status, public.inventory_status, UUID, TEXT, JSONB) TO service_role;

-- ── Expired holds: release the unit and close the hold record ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.release_expired_holds()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r RECORD; v_by UUID; n INTEGER := 0;
BEGIN
  FOR r IN SELECT i.id, i.org_id, i.held_until FROM public.inventory_items i
            WHERE i.status = 'on_hold' AND i.held_until IS NOT NULL AND i.held_until <= now()
            ORDER BY i.held_until LIMIT 500 FOR UPDATE SKIP LOCKED
  LOOP
    SELECT coalesce(h.held_by, (SELECT sh.changed_by FROM public.inventory_status_history sh
                                 WHERE sh.inventory_id = r.id AND sh.new_status = 'on_hold' ORDER BY sh.created_at DESC LIMIT 1))
      INTO v_by FROM (SELECT 1) one LEFT JOIN public.unit_holds h ON h.inventory_id = r.id AND h.status = 'active';
    IF v_by IS NULL THEN
      SELECT m.profile_id INTO v_by FROM public.org_members m
       WHERE m.org_id = r.org_id AND m.role = 'owner' ORDER BY m.joined_at LIMIT 1;
    END IF;
    CONTINUE WHEN v_by IS NULL;
    UPDATE public.inventory_items SET status = 'available', updated_at = now() WHERE id = r.id;
    UPDATE public.unit_holds SET status = 'expired', closed_at = now() WHERE inventory_id = r.id AND status = 'active';
    INSERT INTO public.inventory_status_history (inventory_id, org_id, previous_status, new_status, changed_by, reason, metadata)
    VALUES (r.id, r.org_id, 'on_hold', 'available', v_by, 'Hold expired',
            jsonb_build_object('automatic', true, 'held_until', r.held_until));
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.release_expired_holds() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_expired_holds() TO service_role;

-- ── Reconcile: records for units whose status was set without one ──────────────────────────────────────────────────
-- Units On Hold get a hold record; units Booked or Sold with no live booking get one, marked 'reconciled' and linked to
-- a lead only when exactly one lead is linked to the unit. Used once below for existing data, and by demo seeding,
-- which writes statuses directly. p_org NULL = every workspace.
CREATE OR REPLACE FUNCTION public.reconcile_unit_records(p_org UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_holds INTEGER; v_bookings INTEGER;
BEGIN
  INSERT INTO public.unit_holds (org_id, project_id, inventory_id, lead_id, held_by, status, source, expires_at, created_at)
  SELECT i.org_id, i.project_id, i.id,
         (SELECT CASE WHEN count(*) = 1 THEN min(k.lead_id::text)::uuid END FROM public.lead_unit_links k WHERE k.unit_id = i.id),
         (SELECT sh.changed_by FROM public.inventory_status_history sh WHERE sh.inventory_id = i.id AND sh.new_status = 'on_hold' ORDER BY sh.created_at DESC LIMIT 1),
         'active', 'reconciled', i.held_until, coalesce(i.updated_at, now())
    FROM public.inventory_items i
   WHERE i.status = 'on_hold' AND (p_org IS NULL OR i.org_id = p_org)
     AND NOT EXISTS (SELECT 1 FROM public.unit_holds h WHERE h.inventory_id = i.id AND h.status = 'active');
  GET DIAGNOSTICS v_holds = ROW_COUNT;

  INSERT INTO public.bookings (org_id, project_id, inventory_id, lead_id, booking_number, booking_date, status,
                               base_price, additional_charges, total_amount, booking_amount_received, remarks, source)
  SELECT i.org_id, i.project_id, i.id,
         (SELECT CASE WHEN count(*) = 1 THEN min(k.lead_id::text)::uuid END FROM public.lead_unit_links k WHERE k.unit_id = i.id),
         'BK-REC-' || upper(substr(replace(i.id::text, '-', ''), 1, 12)),
         coalesce((SELECT sh.created_at FROM public.inventory_status_history sh WHERE sh.inventory_id = i.id AND sh.new_status = 'booked' ORDER BY sh.created_at DESC LIMIT 1), i.updated_at, now())::date,
         CASE WHEN i.status = 'sold' THEN 'registered' ELSE 'confirmed' END,
         coalesce(i.total_price, 0), 0, coalesce(i.total_price, 0), 0,
         'Reconciled from inventory status (unit was ' || i.status || ' without a booking record).', 'reconciled'
    FROM public.inventory_items i
   WHERE i.status IN ('booked', 'sold') AND (p_org IS NULL OR i.org_id = p_org)
     AND NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.inventory_id = i.id AND b.status IN ('draft', 'confirmed', 'agreement_signed', 'registered'))
  ON CONFLICT (org_id, booking_number) DO NOTHING;
  GET DIAGNOSTICS v_bookings = ROW_COUNT;
  RETURN jsonb_build_object('holds', v_holds, 'bookings', v_bookings);
END $$;
REVOKE ALL ON FUNCTION public.reconcile_unit_records(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_unit_records(UUID) TO service_role;

-- Reconciled bookings are bookkeeping, not today's sales: they earn no performance revenue.
CREATE OR REPLACE FUNCTION public.perf_from_booking()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_closer UUID;
BEGIN
  IF NEW.source = 'reconciled' OR NEW.lead_id IS NULL THEN RETURN NULL; END IF;
  SELECT profile_id INTO v_closer FROM public.performance_events
   WHERE lead_id = NEW.lead_id AND kind = 'deal_closed' ORDER BY occurred_at DESC LIMIT 1;
  v_closer := coalesce(v_closer, (SELECT assigned_to FROM public.leads_all WHERE id = NEW.lead_id));
  IF NEW.status IN ('confirmed', 'agreement_signed', 'registered') AND (TG_OP = 'INSERT' OR OLD.status IN ('draft', 'cancelled')) THEN
    PERFORM public.record_performance_event(NEW.org_id, v_closer, NEW.lead_id, 'revenue',
      'revenue:' || NEW.id || ':' || (SELECT count(*) FROM public.performance_events WHERE dedupe_key LIKE 'revenue:' || NEW.id || ':%'),
      now(), 0, NEW.total_amount, 0);
  ELSIF TG_OP = 'UPDATE' AND NEW.status = 'cancelled' AND OLD.status IN ('confirmed', 'agreement_signed', 'registered') THEN
    PERFORM public.record_performance_event(NEW.org_id, v_closer, NEW.lead_id, 'revenue',
      'revenue:' || NEW.id || ':' || (SELECT count(*) FROM public.performance_events WHERE dedupe_key LIKE 'revenue:' || NEW.id || ':%'),
      now(), 0, -NEW.total_amount, 0, '{"cancelled": true}'::jsonb);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.perf_from_booking() FROM PUBLIC, anon, authenticated;

SELECT public.reconcile_unit_records(NULL);

COMMIT;
