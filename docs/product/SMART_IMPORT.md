# Smart lead import

Leads → Import takes any lead sheet and turns it into RE leads. No template is needed.

## What it reads

- Excel (.xlsx, .xls, .xlsm), .ods, CSV, TSV, and Google Sheets downloads (File → Download → .xlsx). Limits: 15 MB
  and 20,000 rows per import.
- Every tab that has rows is offered. The largest tab is picked first.
- The header row is found even below title rows ("Leads report — Nov"). Blank headers are named by their column letter;
  repeated headers are numbered.
- The file is read in the browser and never uploaded. Only the cleaned leads are sent, in batches of 500, to
  `POST /api/leads/import`. That route checks every lead again with the same schema (`lib/import/lead-row.ts`).
- PDFs, Word files and photos get a message asking for a spreadsheet. Reading those with AI is phase 2: the whole
  document would go to the AI provider, so the person must be told first.

## Matching columns (`lib/import/smart.ts`)

Each column is matched in this order:

1. **Saved**: the field this workspace chose for the same column title last time (`lead_import_columns`).
2. **Auto**: known titles from our template, Sell.Do, LeadSquared, TeleCRM, lead forms and portals. Specific
   meanings are checked first: "Project name" is a project and "Next follow-up date" is not the enquiry date.
3. **Guessed**: from what the values look like (phones, e-mails, dates, "50L–1.2Cr").
4. **Rio**: for columns that are still unknown, in the background, when an AI provider is configured.

The person can change any match. Unmatched columns are kept in the lead's notes as "Column: value", so nothing in the
file is lost. Choices the person made, and Rio's suggestions that were used, are saved for next time.

### What Rio sees (`lib/import/rio-columns.ts`)

- Rio sees column titles and the shape of the values ("phone", "date", "text").
- It also sees up to three values, but only from columns that are clearly short lists (stage or source names) and
  only values repeated at least three times.
- It never sees names, phone numbers, e-mail addresses or links. The server filters again, whatever the browser
  sends.
- Low-confidence answers are dropped.
- Rio never overrides the person, a saved choice or a known title.

## Cleaning

| Value | Result |
| --- | --- |
| Phones | "(+91)-98765 43210", "098765-43210", "919876543210" → `+919876543210`. Extra numbers go to notes. Excel "E+" numbers are refused with a fix. |
| Budgets | "50L–1.2Cr", "50-60 lakhs", "Above 1 Cr", "upto 80L", "₹85,00,000". A column's unit is used for bare numbers ("Budget (Lakhs)": 75). Unreadable values go to notes. |
| Dates | Excel dates and day-first text ("16/11/2026 2:05 PM") keep the clock time shown. Unreadable dates use the import time, with the original kept in notes. |
| Stages and sources | Translated from CRM wording (`lib/import/crm-mapping.ts`). The original stage is kept in notes. |
| Lists | BHK and preferred location go to `req_configurations` and `req_locations`. |

Rows that can't be imported are listed so the person can fix them inline or skip them. These are rows with a missing
name, a bad phone, a typed e-mail that isn't valid, or the same phone as an earlier row. "Name them from phone" fills
missing names as "Lead ····1234".

Tests: `tests/smart-import.test.mjs` and `tests/db-integration/p73-smart-import.test.mjs`.
