# RLS audit — public schema

**Date:** 2 Dec 2026 · **Method:** clean reset of every migration (through 20260124) on local Supabase, then
`pg_class`, `pg_policies` and `has_table_privilege` for `anon` and `authenticated`. The standing check is
`tests/db-integration/p68-rls-audit.test.mjs` (runs in CI on every PR).

## Summary

| | Tables |
|---|---|
| Tables in `public` | 145 |
| Row-level security **on** | 145 (all) |
| Server-only (RLS on, no policies: `anon` and `authenticated` get no rows whatever the grants) | 108 |
| Member access through policies (`auth_is_member_of_org`, `auth_has_role_in_org`, own rows) | 37 |
| Readable without signing in | 1 — `project_microsites`, published rows only (`is_published = true`) |

The app reads and writes almost everything with the service role from authorised server code
(`lib/auth/tenant.ts`, `lib/auth/permissions.ts`); RLS is the second line, so a leaked anon key or a signed-in
user calling PostgREST directly can't reach another workspace.

## Findings

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | Medium | `profiles` had policy `service_can_insert_profiles` (20260006): `INSERT … WITH CHECK (true)` for **every** role, and `anon` held INSERT. Anyone with the public anon key could insert a profile row for an auth user that had none (only the foreign key to `auth.users` stopped random rows). | **Fixed** in 20260124: policy dropped, INSERT revoked from `anon` and `authenticated`. Profiles are created by the security-definer trigger `handle_new_user()` and service-role code, which bypass RLS. |
| 2 | Low | `integration_connections` is readable by every member of the workspace (policy `org_members_can_read_connections`), including sales executives. It holds no secrets (`credential_ref` is a pointer; tokens live elsewhere), but `last_error` text and account ids are visible. | Recommendation: limit to owners/admins/managers in a follow-up. |
| 3 | Info | Supabase's default grants leave `anon` with table privileges on some tables that have policies. Every such policy calls an `auth_*` helper that is false without a session, so no rows are reachable. | Recommendation (defence in depth): revoke table privileges from `anon` on tables that never serve signed-out callers. |
| 4 | Info | No policy anywhere uses `USING (true)` or `WITH CHECK (true)`. | Guarded by p68. |

## Tables with member policies

| Table | Policies | Has `org_id` |
|---|---|---|
| `customer_onboarding_requests` | 4 | no |
| `integration_connections` | 2 | yes |
| `integration_event_logs` | 2 | yes |
| `integration_project_mappings` | 2 | yes |
| `inventory_import_history` | 3 | yes |
| `inventory_items` | 4 | yes |
| `inventory_status_history` | 1 | yes |
| `lead_activities` | 4 | no |
| `lead_assignments` | 4 | no |
| `lead_response_settings` | 1 | yes |
| `lead_routing_decisions` | 1 | yes |
| `lead_segments` | 1 | yes |
| `lead_tasks` | 2 | yes |
| `leads_all` | 7 | yes |
| `member_leaves` | 2 | yes |
| `notifications` | 2 | yes |
| `org_audit_logs` | 1 | yes |
| `org_invitations` | 1 | yes |
| `org_members` | 4 | yes |
| `org_module_entitlements` | 1 | yes |
| `org_subscription_seat_purchases` | 2 | yes |
| `org_subscriptions` | 1 | yes |
| `organisations` | 2 | no |
| `platform_audit_logs` | 3 | no |
| `platform_mfa_recovery_codes` | 1 | no |
| `platform_users` | 2 | no |
| `profiles` | 3 | no |
| `project_hierarchy_nodes` | 4 | yes |
| `project_microsites` | 1 | yes |
| `projects` | 4 | yes |
| `routing_rules` | 2 | yes |
| `saved_views` | 1 | yes |
| `subscription_plan_versions` | 1 | no |
| `subscription_plans` | 1 | no |
| `support_access_grants` | 1 | yes |
| `team_members` | 2 | yes |
| `teams` | 2 | yes |

All other 108 tables are server-only.

## Related controls added in the same PR

- Bulk lead export (`/api/leads/export`): owners, admins and managers only (`canBulkExportLeads`), 20 per hour per
  person, audited.
- Full workspace backup (Settings → Data export): owner only (`canExportWorkspace`), 3 per day per workspace,
  audited; the ZIP sits in the private `workspace-exports` bucket (no storage policies) behind a 10-minute signed link.

## Research console (20260128)

New tables `platform_staff_capabilities` and `research_salt` and the views `research_leads` and
`platform_client_directory` are server-only: RLS on, no policies, nothing granted to `anon` or `authenticated`
(`research_salt` is not readable even by `service_role` directly; only the view uses it). The new
`organisations.research_*` columns are guarded by a trigger, because workspace admins may update their own
`organisations` row: only the service role can change them, through `set_research_owner_consent` (workspace owner)
and `set_research_agreement` (Platform Owner), both audited. See `docs/product/RESEARCH_CONSOLE.md`.

## Smart lead import (20260129)

`lead_import_columns` (column title → lead field, per workspace; titles and field names only, no lead data) is
server-only: RLS on, no policies, nothing granted to `anon` or `authenticated`. It is read and written by
`/api/leads/import/columns` after `authorizeOrgAccess(orgId, ['owner', 'admin', 'manager'])`, scoped by `org_id`.
Covered by `tests/db-integration/p73-smart-import.test.mjs`. See `docs/product/SMART_IMPORT.md`.

## Project & inventory importer (20260130)

`project_import_extractions` (24-hour draft cache and the daily AI-read count), `project_import_batches` (one row per
confirmed import), `project_import_aliases` (learned column titles and abbreviations, per workspace; never unit,
price or buyer data) and `project_import_requests` (setup requests: a PDF or picture the workspace sent to Production X)
are server-only: RLS on, no policies, nothing granted to `anon` or `authenticated`.
`project_import_commit` and `project_import_undo` are `SECURITY DEFINER`, executable by `service_role` only, and
re-check that the actor is an active owner, admin or manager of the workspace and that an existing project belongs to
it. Without a request the commit accepts sheets only; a PDF or picture needs a request of the same workspace that is
`ready_for_client` and, if it named a project, the same project. A trigger keeps requests to their workspace's
projects, at most 3 open new-project requests, one open request per project, and never edits the file, workspace or a
closed request. Both buckets are private (15 MB): `project-import-tmp` (browser uploads with a one-time signed URL into
`{org_id}/{uuid}`; the server downloads and deletes it at once) and `project-import-requests` (the file of an open
request, deleted when it closes). Workspace routes authorise with `authorizeOrgAccess` / `authorizeProjectAccess` and
`PROJECT_IMPORT_ROLES` first.

**Scoped staff access (customer-initiated).** Production X staff (super_admin, platform_admin, support_agent; MFA)
read a request's file and draft, and run the reader, only because the workspace sent that request, only while it is
open, and only that request — no other workspace data. Every action is in `platform_audit` and the workspace's
`org_audit_logs` (`actor_kind = 'platform'`). Staff cannot import: only a workspace owner, admin or manager confirms.
Covered by `tests/db-integration/p74-project-import.test.mjs`. See `docs/product/PROJECT_IMPORT.md`.

## Managed plot-map set-up (20260132)

`plot_map_setup_requests` (a layout file a workspace sent to Production X for map set-up) is server-only: RLS on, no
policies, nothing granted to `anon` or `authenticated`. Bucket `plot-map-requests` is private (25 MB): the browser
uploads to `tmp/{org_id}/{uuid}` with a one-time signed URL; the server moves it to `{org_id}/{request_id}` and deletes
the hand-over copy. A trigger keeps a request in its workspace (project, layout and version), allows one open request
per project, never changes the file, sender or note, only lets the file path be cleared, enforces the status order, and
freezes a closed request entirely. `plot_map_staff_may_draw`, the replaced `save_plot_map_shapes_as_staff` and
`plot_map_request_go_live` are `SECURITY DEFINER`, `service_role` only.

**Scoped staff access (customer-initiated; approved exception).** Production X staff (`CAN.plotMapSetup`, MFA) see a
request's file (10-minute link) and its draft version only because the workspace sent that request, only while it is
open, and draw only on that request's draft while it is in progress — never another version, never unit links, unit
numbers or prices. Staff cannot approve or publish: "Approve & Go Live" is an owner/admin action, re-checked in
`plot_map_request_go_live`, which links only plots without a unit and publishes through `plot_map_version_action` in one
transaction. Every staff action is in `platform_audit` and the workspace's `org_audit_logs` (`actor_kind = 'platform'`);
the file is deleted when the request closes. Covered by `tests/db-integration/p75-plot-map-requests.test.mjs`.

## SECURITY DEFINER lockdown (20260131, emergency)

Found 2026-12-08 on the Mumbai production database: all 211 `SECURITY DEFINER` functions in `public` were executable
by `anon` and `authenticated` (the per-function REVOKEs were lost in the database move). The migration revokes
`EXECUTE` on every definer function from `PUBLIC`, `anon` and `authenticated`, grants it to `service_role`, and
re-grants only the allowlist a clean run of all migrations leaves: the `auth_*` RLS helpers, `reserve_employee_seat_atomic`
(authenticated) and `plot_map_embed_origins`. `tests/db-integration/p76-definer-lockdown.test.mjs` fails if any other
definer function becomes executable by `anon`/`authenticated` or by `PUBLIC`; its query is the production check.
