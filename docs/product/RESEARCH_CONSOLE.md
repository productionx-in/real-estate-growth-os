# Research & client data (Console → Research & client data)

A sortable, filterable view of RE's customers and of anonymised lead attributes for market research, with a
Google Sheets-ready CSV export. It is the **only** exception to "staff never read customer business data"
(`CLAUDE.md`), and the exception is narrow: anonymised, non-personal rows, only from workspaces with consent on
both sides.

## Consent: both sides, always

| Side | Who | Where | Stored as |
| --- | --- | --- | --- |
| Workspace | Workspace **owner** only | Settings → Organisation → Research data sharing | `organisations.research_opt_in`, `research_opt_in_at`, `research_opt_in_by` |
| Production X | Platform Owner (`super_admin`) only | Console → Research → Clients → Signed agreement | `organisations.research_agreement_ref` (3–120 chars), `research_agreement_at`, `research_agreement_by` |

Rows appear only while **both** are set (and the workspace is not a demo). Switching either off removes the
workspace from research at once — the view checks consent on every read; nothing is copied.

The columns can only be changed by the service role (trigger `research_columns_server_only`), through the
functions `set_research_owner_consent` and `set_research_agreement`, which lock the row and write the audit log.

## What a research row holds (`research_leads` view)

Research ID (an md5 of the lead ID and a secret salt, so it cannot be traced back), client name and type, lead
source, property type (flat / plot / villa / commercial / mixed use), BHK / configuration, area band, budget band,
facing, corridor, city, pipeline stage, first-response band, site-visit status and the created date (IST).

Never included: buyer name, phone, e-mail, notes, address, custom fields, source metadata, assigned person, lead
ID or external IDs. A corridor or city with **fewer than 5 leads** in a workspace is shown as **Other**, so a rare
location cannot single out a buyer. Deleted, merged and duplicate leads are left out.

## Clients tab (`platform_client_directory` view)

Company, type, most common project city, plan, active projects (not completed), onboarding date, the workspace
owner's name / e-mail / phone, and research status. This is customer account metadata (who our customers are),
not their business data. Demo workspaces are left out.

## Who can see and export

| Role | View | Export CSV |
| --- | --- | --- |
| Platform Owner (`super_admin`) | always | always |
| Other staff | with `researchDataView` | with `researchDataView` **and** `researchDataExport` |

The Platform Owner grants these per person in Console → Staff (`platform_staff_capabilities`). Taking away View
also takes away Export. Checked on the server in `lib/dal/research.ts` on every request; the nav entry only
appears for people who pass that check.

## Export

"Export CSV" downloads exactly the current filters and sort (all pages, up to 50,000 rows), UTF-8 with BOM so
Excel and Google Sheets read ₹ correctly, with formula escaping (`lib/utils/csv.ts`).

## Audit

| Event | Log |
| --- | --- |
| `research.consent_given` / `research.consent_withdrawn` | the workspace's own `org_audit_logs` |
| `research.agreement_recorded` / `research.agreement_cleared` | `platform_audit_logs` and the workspace's `org_audit_logs` |
| `research.access_granted` / `research.access_revoked` | `platform_audit_logs` |
| `research.leads_exported` / `research.clients_exported` | `platform_audit_logs` (filters and row count, never contents) |

## Tests

- `tests/research-console.test.mjs` — filters, CSV safety, no personal-data columns, status, permission checks,
  route order.
- `tests/db-integration/p71-research-console.test.mjs` — one-sided consent is not enough, withdrawal is
  immediate, the "Other" threshold, no PII columns, `anon` / `authenticated` blocked, the trigger guard, grants,
  and audit rows.
