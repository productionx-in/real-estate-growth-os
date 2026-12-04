# Import inventory — projects and units from a file

Owners, admins and managers add a project and its units from a price list, or ask Production X to set them up from a
brochure, rate card or layout picture. A person always reviews and confirms; nothing is saved before Confirm.

## Where

- **Projects → Import inventory** — creates a new project or adds to an existing one.
- **A project → Import inventory** — opens with that project chosen.

Sales executives, team leads, post-sales and read-only members don't see the buttons; the page is a 404 and every API
route answers 403. Rio's chat takes no files: asked about importing, it explains the steps, links owners, admins and
managers to the page, and tells other roles that it needs an owner, admin or sales manager.

## Two paths

| File | Path | Cost to the workspace |
| --- | --- | --- |
| CSV / XLSX (15 MB, 5,000 rows) | **Self-serve.** Read at once by the local reader (never AI), then review and confirm. | ₹0 |
| PDF (15 MB, 10 pages) or PNG / JPG | **Setup request** to Production X. The workspace never starts the AI. | Per the plan / services |

Type is decided from the file's bytes, not its name. Over 10 pages: "This PDF has N pages. We read up to 10 pages per
request — upload just the price-sheet and layout pages…".

The browser uploads to a private hand-over bucket (`project-import-tmp`) with a one-time URL — request bodies are
capped at 4.5 MB on the host — and the server downloads and **deletes the hand-over copy at once**. Left-overs older
than an hour are swept.

## Setup requests

1. The workspace chooses a PDF or picture, picks "A new project" or an existing one, adds an optional note and sends
   it. The file moves to the private `project-import-requests` bucket (`{org_id}/{request_id}`); nothing is read yet.
   Status **pending_review**. One open request per existing project; at most 3 open new-project requests.
2. Production X opens **Console → Import requests** (Platform Owner, platform admins, support; MFA). Staff see that
   request's file (10-minute link) and run **Rio's reader** (AI: Gemini → OpenAI → Claude; the local reader for text
   PDFs) — status **processing**. They check the draft and **Send draft to the workspace** (**ready_for_client**) or
   **Return to the workspace** with a reason (**rejected**).
3. The workspace sees "Ready for your review" on the Import inventory page, opens the draft (badge "Prepared by
   Production X"), fixes anything, and confirms — or **Ask Production X for changes** with a note (back to
   pending_review). It can cancel an open request at any time.
4. Confirm imports the draft through the same commit as sheets, with the request id; the request becomes **imported**.

The file is deleted when the request closes (imported, returned or cancelled). Staff see a request's file and draft
only while it is open, every staff action is logged in the platform audit log and in the workspace's audit log
(`actor_kind = 'platform'`), and staff never see the workspace's other data.

## AI use

- Only from the Console, on a request the workspace sent. One AI call per file, strict JSON schema, then Zod
  validation; out-of-range values are dropped. The document is treated as data, never as instructions.
- The same file (SHA-256) within 24 hours reuses the saved draft.

## Review

- Mode: **Create a new project + inventory** or **Add inventory to an existing project** (locked when a request was
  for a project).
- Project card: name, type, location, city, approval number (RERA / HMDA / DTCP), base rate per Sq.Yd/Sq.Ft. Fields
  the reader wasn't sure of are amber.
- Unit table: inline edit, add / delete rows, 50 per page, "show rows to check". Red rows block Confirm (missing
  number or area, duplicate in the file or already in the project); amber rows are worth a check.
- Sheets: re-match any column; map words the reader didn't recognise (facing, status).
- Plan limits: a banner with a link to Plan & billing when the import would go over.

## Confirm and undo

`project_import_commit` creates the project (optional) and every unit in one transaction, records a batch
(`project_import_batches`) and the audit entry `project.imported`. Any duplicate, invalid row or plan limit cancels
everything — including a new project. Without a request it accepts sheets only; with a request id it requires that
request to be ready_for_client, in the workspace and (if it named one) for the same project, takes the file kind,
source and SHA-256 from the request, and closes it.

Undo (`project_import_undo`) is available for **7 days** and is refused once any unit's status has changed since
the import (the batch keeps each unit's imported status in `unit_statuses`, so a unit the file marked Sold is fine), or
anything points at it (lead links, holds, bookings, map shapes, status history). It removes the project
too if the import created it and nothing else was added. Audit entry: `project.import_undone`.

## Learning

On Confirm, column titles and the facing / status words the person mapped by hand are saved per workspace in
`project_import_aliases` (titles and short words only; values are checked against the allowed lists). The local reader
uses them next time. Never shared between workspaces.

## Interactive plot map

A plot map is set up separately: open the project and choose **Map**.

## Tests

- `tests/project-import.test.mjs` — file checks, page limit, local PDF and sheet reading, AI reply validation,
  provider order and fallbacks, daily limit and cache, review, commit payload, role gating, sheets-only self-serve
  route, Console-only reader, no files in Rio's chat.
- `tests/db-integration/p74-project-import.test.mjs` — grants and RLS (four tables, both buckets), roles,
  cross-workspace refusal, atomic commit and rollback, PDFs only through a ready request, request limits and
  immutability, the full request lifecycle (submit → staff reader → send → changes → confirm / return) with file
  deletion, plan limit, audit, undo and its refusals, aliases per workspace.
