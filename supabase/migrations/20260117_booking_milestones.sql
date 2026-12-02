-- 20260117_booking_milestones.sql
-- Post-sales: a booked unit's payment schedule as milestones (Booking → Agreement → Plinth → Slab → Brickwork →
-- Finishing → Handover, or the developer's own). Each milestone has its share of the total, an optional due date,
-- and moves pending → demanded → paid (with the amount and receipt number). Server-only (service role); the app
-- authorises every read and write against the booking's lead (lib/dal/milestones.ts).

BEGIN;

CREATE TABLE IF NOT EXISTS public.booking_milestones (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       UUID NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  booking_id   UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  seq          INTEGER NOT NULL CHECK (seq BETWEEN 1 AND 30),
  name         TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  stage        TEXT NOT NULL DEFAULT 'custom' CHECK (stage IN ('booking', 'agreement', 'plinth', 'slab', 'brickwork', 'finishing', 'handover', 'custom')),
  pct          NUMERIC(6, 3) NOT NULL CHECK (pct > 0 AND pct <= 100),
  amount       NUMERIC(15, 2) NOT NULL CHECK (amount >= 0),
  due_date     DATE,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'demanded', 'paid')),
  demanded_at  TIMESTAMPTZ,
  paid_at      TIMESTAMPTZ,
  paid_amount  NUMERIC(15, 2) CHECK (paid_amount IS NULL OR paid_amount >= 0),
  receipt_no   TEXT CHECK (receipt_no IS NULL OR char_length(receipt_no) <= 40),
  updated_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (booking_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_booking_milestones_org ON public.booking_milestones (org_id);
CREATE INDEX IF NOT EXISTS idx_booking_milestones_updated_by ON public.booking_milestones (updated_by);

-- The milestone's organisation is its booking's.
CREATE OR REPLACE FUNCTION public.guard_booking_milestone()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = NEW.booking_id AND b.org_id = NEW.org_id) THEN
    RAISE EXCEPTION 'booking milestone: booking belongs to another organisation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_booking_milestone ON public.booking_milestones;
CREATE TRIGGER trg_guard_booking_milestone BEFORE INSERT OR UPDATE ON public.booking_milestones
  FOR EACH ROW EXECUTE FUNCTION public.guard_booking_milestone();

ALTER TABLE public.booking_milestones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_milestones FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.booking_milestones TO service_role;

COMMIT;
