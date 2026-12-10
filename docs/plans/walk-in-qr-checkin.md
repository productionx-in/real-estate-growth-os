# Walk-in QR check-in — technical plan (for approval; no code written)

## Goal
A per-project QR code on the sales-lounge desk. A walk-in (or the receptionist, on a tablet) enters Name + Phone +
preferred configuration or plot, and the visitor becomes a lead assigned to the rep who is on duty, with a completed
site visit recorded.

## What already exists and is reused
- `route_new_lead(...)` (20260096) — routing by rule, team and rotation; `team_members.is_on_duty` (20260038) already
  means "on duty" for rotation. No new assignment engine.
- `lib/integrations/forms/ingest.ts` — rate limits, spam checks, duplicate-phone handling for public enquiries.
- `site_visits` + `site_visit_sync()` (20260049) — one visit per live lead, status `checked_in`, tasks and alerts.
- `qrcode` (already a dependency, used by MapSharePanel).

## Design
1. **Token, not a guessable URL.** New table `walk_in_links (id, org_id, project_id, token_hash, label, active,
   created_by, created_at, revoked_at)`. The QR encodes `/walk-in/<token>`; only a SHA-256 hash is stored, the token is
   shown once at creation (like other share links). Revoke = set `revoked_at`; re-issue = new token.
2. **Public page `/walk-in/[token]`** (noindex, no login, light-only, mobile-first, one screen): project name, Name,
   Mobile (+91 validated by `indianMobile`), preferred configuration (the project's unit types) or plot number (picker
   from available units), consent line. Receptionist mode `?kiosk=1` resets to a blank form after submit.
3. **Submit API `POST /api/public/walk-in`** (service role, server-side only): resolves token → org + project, applies
   the same rate limit and honeypot as the enquiry form, de-duplicates by phone within the org (an existing lead gets a
   "visited again" activity and keeps its owner), otherwise inserts a lead with source `walk_in` (new enum value) and
   calls `route_new_lead`. Then inserts a `site_visits` row (`status='checked_in'`, scheduled now) so the visit appears
   in Today, reports and the rep's alert. Returns only "Thanks — <rep first name> will be with you", never lead data.
4. **On-duty rep.** Uses the existing routing (team rotation over `is_on_duty` members). Rules can target source
   `walk_in` + project. If nobody is on duty the lead goes to the project's fallback owner/manager, as routing already
   does, and an alert fires (existing `notify_lead_assignment`).
5. **Admin UI.** Project → "Walk-in QR": create/revoke, print-ready A5 poster (RE by PX branding, project name, QR),
   a list of today's walk-ins, and an "on duty" toggle visible to reps on their Today page (it already exists for teams;
   surface it).

## Security and tenancy
- RLS on, no anon grants; the public path only runs through the server route. Token lookup by hash; constant-time.
- Every query scoped by `org_id` from the token. Cross-tenant negative tests: token of org A cannot create or read
  anything in org B; revoked token returns the same generic "link not active" page; rate limit per token + per IP.
- Platform staff never see walk-in data (customer business data rule). Audit log entry on create/revoke.
- No PII in URLs or logs; the page sends nothing to third parties.

## Open decisions for you
1. Receptionist-entered or visitor-entered (or both)? Plan supports both; kiosk mode is the receptionist case.
2. Should a repeat visitor (existing lead) be re-routed, or stay with the current owner? Plan: stay with owner.
3. Add `walk_in` as a new lead source (enum migration, additive) — OK?
4. Plan gating: include on all plans, or only Growth and above?

## Delivery
One PR, one additive migration (table + enum value + RLS), API route, public page, admin panel, poster, tests
(unit: token + validation; db-integration: RLS/cross-tenant, dedupe, routing to on-duty rep, revoked token).
Applied to production only through the build's migration step, with read-only checks before and after.
