-- 20260124_rls_audit_fixes.sql — fixes from the RLS audit (docs/security/RLS_AUDIT.md).
--   * profiles: the 20260006 policy "service_can_insert_profiles" allowed INSERT ... WITH CHECK (true) for every
--     role, so anyone holding the public (anon) key could insert a profile row for an auth user that had none.
--     Profiles are created by the security-definer trigger handle_new_user() and by server code using the
--     service role, both of which bypass RLS, so the policy is dropped and INSERT is revoked from anon and
--     authenticated.
BEGIN;
DROP POLICY IF EXISTS "service_can_insert_profiles" ON public.profiles;
REVOKE INSERT ON public.profiles FROM anon, authenticated;
COMMIT;
