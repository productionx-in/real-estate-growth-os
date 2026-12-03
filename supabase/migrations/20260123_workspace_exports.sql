-- 20260123_workspace_exports.sql — Settings → Data export: the owner's full workspace backup (ZIP of CSV + JSON).
-- The file is built on the server and stored in a PRIVATE bucket at <org_id>/backup.zip (one per workspace,
-- replaced by the next export); the owner downloads it through a signed link that expires in 10 minutes.
-- No storage policies are added, so only the service role (the authorised export route) can read or write it.
BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('workspace-exports', 'workspace-exports', false, 524288000, ARRAY['application/zip'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 524288000, allowed_mime_types = ARRAY['application/zip'];

COMMIT;
