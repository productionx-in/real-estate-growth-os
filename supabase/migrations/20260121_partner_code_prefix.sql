-- 20260121_partner_code_prefix.sql — new agency partner codes start with RE- (the product's name) instead of the
-- retired RGP- prefix. Codes already handed out are NOT changed: partners have shared them, so RGP- codes keep working
-- everywhere a code is typed (lib/partners/rules.ts accepts both). Only the generator changes; grants are kept.
BEGIN;
CREATE OR REPLACE FUNCTION public.partner_ensure_code(p_agency UUID, p_actor UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp
AS $$
DECLARE v_code TEXT; v_type public.org_type; i INT := 0;
BEGIN
  PERFORM public.partner_assert_role(p_agency, p_actor, ARRAY['owner', 'admin']);
  SELECT type, partner_code INTO v_type, v_code FROM public.organisations WHERE id = p_agency FOR UPDATE;
  IF v_type <> 'channel_partner' THEN RAISE EXCEPTION 'partner: only agencies have a partner code' USING ERRCODE = 'check_violation'; END IF;
  IF v_code IS NOT NULL THEN RETURN v_code; END IF;
  LOOP
    i := i + 1;
    -- 'RE-' and 10 characters from an unambiguous alphabet (no 0/O, 1/I/L): about 2^48 codes.
    v_code := 'RE-' || (SELECT string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(b, n) % 31), 1), '' ORDER BY n)
                          FROM (SELECT gen_random_bytes(10) b) r, generate_series(0, 9) n);
    BEGIN
      UPDATE public.organisations SET partner_code = v_code WHERE id = p_agency;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF i >= 5 THEN RAISE; END IF;
    END;
  END LOOP;
  PERFORM public.partner_audit(p_agency, p_actor, 'partner.code_created', 'organisation', p_agency, '{}'::jsonb);
  RETURN v_code;
END;
$$;
COMMIT;
