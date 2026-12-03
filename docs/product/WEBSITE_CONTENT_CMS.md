# Website content (Console → Website content)

The words on the public website, edited by Production X staff without a code change. Plans and amounts stay in
Console → Pricing (`docs/product/PRICING_CMS.md`); this covers everything else.

## What can be edited

| Page | Path | Sections |
| --- | --- | --- |
| Home page | `/` | SEO, hero, lead sources (ready / needs setup), problem, how it works, product areas, roadmap headings, audiences, migration, closing call to action, FAQ |
| Pricing page | `/pricing` | SEO, header, "every plan includes", ROI calculator heading, FAQ, closing link |
| Inventory management | `/inventory-management` | SEO, hero, definition, outcomes, how it works, details, FAQ |
| Product tour | `/tour` | SEO, intro, closing (the tour screens are part of the product) |
| Header, footer & announcement | every public page | header button, announcement bar, footer text and extra links, expert WhatsApp, walkthrough link |

Every section can be hidden from the page with **Shown on the page**. Icons, layout, the roadmap items and the tour
screens stay in code.

## Workflow

1. **Edit**: change the fields. Nothing is saved yet ("Unsaved changes"); **Undo changes** returns to the last save.
2. **Save draft**: there is at most one draft per page. Saving again updates it.
3. **Preview**: opens the page with the draft, for your browser only (Next.js draft mode). Visitors still see the
   live version. **Switch preview off** with `/api/platform/site-content/preview?off=1`, or close the browser.
4. **Publish**: a two-step confirm. The draft becomes the live version, the old version is kept as history, and
   the page refreshes within seconds. If someone saved the draft again after you opened it, publishing is refused
   ("the draft changed"); reload and check.
5. **History → Restore**: publishes a copy of any earlier version as a new version. Nothing is ever deleted
   except an unpublished draft (**Discard draft**).

## Who can do what

| Role | Read drafts and history | Edit, publish, restore |
| --- | --- | --- |
| Platform Owner (`super_admin`), platform admin | yes | yes |
| Sales manager, auditor | yes | no |
| Everyone else | no | no |

Capabilities `siteContentView` and `siteContent` in `lib/platform/portal.ts`. Every write is checked on the server
(`lib/dal/site-content.ts`) behind MFA (`staffActor`), and audited in `platform_audit_logs` with
`target_entity_type = 'site_content'`, the version row as target and the page in metadata:
`site_content.draft_saved`, `site_content.section_toggled`, `site_content.draft_discarded`,
`site_content.published`, `site_content.rolled_back`.

## Rules every save must pass (`lib/site-content/schema.ts`)

- Plain text only: `<`, `>` and control characters are refused. Pages render it as React text, never HTML.
- Links: a site path (`/demo`, `#faq`) or `https://` only. No `http:`, `javascript:`, `data:`, `//host` or
  credentials in the URL. The walkthrough link must be `https://`.
- Unverified claims (`lib/marketing/claims.ts` `BLOCKED_PHRASES`, e.g. "0% markup", "live in 48 hours") are refused
  anywhere on the page.
- Lead sources that need the customer's own account (Meta, Google Ads, WhatsApp Business, portals) cannot be listed
  under "ready to use".
- SEO: title 10–80 characters, description 50–200. Above 60 / 160 the editor warns that search results may cut it off.

If a stored version ever fails these rules (for example after a rule is tightened), the page shows the built-in copy
in `lib/site-content/defaults.ts` instead. The website never breaks.

## Data

Migration `20260127_site_content.sql`: table `site_content_versions` (draft / published / superseded, one draft and
one published per page, enforced by partial unique indexes). Visitors (`anon`, `authenticated`) can read only
published rows and only the public columns; all writes go through the service role and the functions
`site_content_save_draft`, `site_content_publish` and `site_content_rollback`, which lock per page. Version 1 of each
page is seeded with the copy that was live before the CMS; `tests/site-content.test.mjs` checks that the seed equals
`defaults.ts` (regenerate with `node scripts/site-content/print-seed.mjs`).

Pages read the content through `lib/site-content/load.ts` (cached 5 minutes, tag `site-content:<page>`; publishing
and restoring revalidate the tag and the page path).

## Tests

- `tests/site-content.test.mjs` — rules, seed = defaults, fallback, route and DAL checks, capabilities.
- `tests/db-integration/p70-site-content.test.mjs` — RLS, column grants, one draft, stale-draft refusal, racing
  publishes, restore.
