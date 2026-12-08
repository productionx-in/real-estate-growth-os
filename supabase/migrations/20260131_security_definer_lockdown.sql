-- 20260131_security_definer_lockdown.sql — EMERGENCY: re-assert who may run SECURITY DEFINER functions.
--
-- Found 2026-12-08 on the Mumbai production database: every SECURITY DEFINER function in public (211) was executable
-- by anon and authenticated — the per-function REVOKEs in earlier migrations were lost when the database was moved.
-- Many of these functions trust their p_actor argument because only the server (service_role) was meant to call them.
--
-- This migration is idempotent and makes the state independent of history:
--   1. every SECURITY DEFINER function in public: REVOKE EXECUTE from PUBLIC, anon, authenticated; GRANT to service_role;
--   2. re-grant only what RLS policies and signed-in clients genuinely need — exactly the grants a clean run of every
--      earlier migration leaves:
--        authenticated: the auth_* RLS helpers, reserve_employee_seat_atomic (checks auth.uid() and the caller's role)
--        anon:          the auth_* helpers that policies evaluate for every role (they return NULL without a session),
--                       plot_map_embed_origins (public embed check)
--   record_map_share_view, record_document_view and verify_invitation_token are called by the server with the service
--   role, so anon does not need them. Trigger functions need no EXECUTE grant at all.
-- tests/db-integration/p76-definer-lockdown.test.mjs fails if anything outside this allowlist becomes executable again.

DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef AND p.prokind = 'f'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.auth_has_role_in_org(UUID, TEXT[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_is_member_of_org(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_is_platform_role(public.platform_role[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_org_id() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_profile_id() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_new_role_sees_lead(UUID, UUID, public.lead_status) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_new_role_works_lead(UUID, UUID, public.lead_status) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_shares_team(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_employee_seat_atomic(UUID, TEXT, public.member_role, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.plot_map_embed_origins(TEXT) TO anon, authenticated;
