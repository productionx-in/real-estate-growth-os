# Import with Rio — projects and inventory from a document

Owners, admins and managers turn a brochure, rate card, layout picture or price list into a project and its units.
Rio drafts; a person reviews and confirms. Nothing is saved before Confirm.

## Where

- **Projects → Import with Rio (PDF / Image / Sheet)** — creates a new project or adds to an existing one.
- **A project → Import with Rio** — opens with that project chosen.
- **Rio chat → paperclip** (owners, admins, managers only) — the file opens the same review screen. Rio never saves.

Sales executives, team leads, post-sales and read-only members don't see the buttons or the paperclip; the page is a
404 and every API route answers 403.

## Files

| Type | Limit | Read by |
| --- | --- | --- |
| PDF | 10 MB, 10 pages | AI (Gemini → OpenAI → Claude); local reader if AI is down |
| PNG / JPG | 10 MB, shrunk to 2,000 px | AI only |
| CSV / XLSX | 15 MB, 5,000 rows | Always local — never AI |

Over 10 pages: "This PDF has N pages. Rio reads up to 10 pages at a time — upload just the price-sheet and layout
pages…". Type is decided from the file's bytes, not its name.

The browser uploads to a private hand-over bucket (`project-import-tmp`) with a one-time URL — request bodies are
capped at 4.5 MB on the host — and the server downloads and **deletes the file before reading it**. Left-overs older
than an hour are swept. Files are never stored.

## AI use and cost

- One AI call per file, strict JSON schema, then Zod validation; out-of-range values are dropped. The document is
  treated as data, never as instructions.
- 20 AI reads per workspace per rolling 24 hours. The same file (SHA-256) within 24 hours reuses the saved draft and
  doesn't count. Sheets never count.
- When every provider is down or the limit is reached: a text PDF is read locally (approval numbers, ₹ rates per
  Sq.Yd/Sq.Ft, BHK, facing, table rows) with the banner **"Extracted locally — please review carefully"**; a picture
  or scanned PDF shows "try again in a few minutes — or upload the price list as CSV or Excel".

## Review

- Mode: **Create a new project + inventory** or **Add inventory to an existing project**.
- Project card: name, type, location, city, approval number (RERA / HMDA / DTCP), base rate per Sq.Yd/Sq.Ft. Fields
  Rio wasn't sure of are amber.
- Unit table: inline edit, add / delete rows, 50 per page, "show rows to check". Red rows block Confirm (missing
  number or area, duplicate in the file or already in the project); amber rows are worth a check.
- Sheets: re-match any column; map words Rio didn't recognise (facing, status).
- Plan limits: a banner with a link to Plan & billing when the import would go over.

## Confirm and undo

`project_import_commit` creates the project (optional) and every unit in one transaction, records a batch
(`project_import_batches`) and the audit entry `project.imported`. Any duplicate, invalid row or plan limit cancels
everything — including a new project.

Undo (`project_import_undo`) is available for **7 days** and is refused once any unit's status has changed since
the import (the batch keeps each unit's imported status in `unit_statuses`, so a unit the file marked Sold is fine), or
anything points at it (lead links, holds, bookings, map shapes, status history). It removes the project
too if the import created it and nothing else was added. Audit entry: `project.import_undone`.

## Learning

On Confirm, column titles and the facing / status words the person mapped by hand are saved per workspace in
`project_import_aliases` (titles and short words only; values are checked against the allowed lists). The local reader
uses them next time. Never shared between workspaces.

## Tests

- `tests/project-import.test.mjs` — file checks, page limit, local PDF and sheet reading, AI reply validation,
  provider order and fallbacks, daily limit and cache, review, commit payload, role gating.
- `tests/db-integration/p74-project-import.test.mjs` — grants and RLS, roles, cross-workspace refusal, atomic commit
  and rollback, plan limit, audit, undo and its refusals, aliases per workspace.
