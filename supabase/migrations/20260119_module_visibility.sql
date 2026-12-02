-- 20260119_module_visibility.sql — Settings → Modules (#53): modules a workspace's owners and admins hide from their
-- team's navigation (lib/settings/visibility.ts). A display preference only: plan entitlements
-- (org_module_entitlements), permissions and every API stay as they are. org_settings keeps its RLS and grants
-- (service role only, 20260074); the settings route checks owner/admin and audits each change.
BEGIN;
ALTER TABLE public.org_settings
  ADD COLUMN IF NOT EXISTS modules JSONB NOT NULL DEFAULT '{}'::jsonb;
COMMENT ON COLUMN public.org_settings.modules IS
  'Modules hidden from the workspace navigation by its owners/admins: {"hidden": [module keys]}. Not an entitlement.';
COMMIT;
