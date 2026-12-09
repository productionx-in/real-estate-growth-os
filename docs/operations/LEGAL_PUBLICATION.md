# Legal and company pages

Pages: `/privacy`, `/terms`, `/refund-cancellation`, `/data-deletion`, `/security`, `/disclaimer`, `/about`, `/contact`.
`/privacy-policy`, `/terms-of-service` and `/refund-policy` redirect permanently (`next.config.ts`). All pages read their
facts from `lib/legal.ts`; they are public, indexed, in the sitemap and linked from the global footer.

**Status (9 Dec 2026):** published with the owner's details (trading name Production X, Hyderabad, +91 70753 23598,
re@productionx.in, grievance contact Kiran Kumar Basa). **The text has not been reviewed by counsel.** Have it reviewed
before relying on it, and before Meta / Google App Review if their reviewers or your advisers require it.

## Still empty on purpose (never guessed in code)

| Field in `lib/legal.ts` | When to fill |
|---|---|
| `LEGAL.legalName` | Once the company is incorporated (exact name on the certificate) |
| `LEGAL.cin` | Once issued; the Contact page then shows it |
| `LEGAL.registeredAddress` | Once there is a registered office; until then the pages say "Hyderabad, Telangana, India" |

## Commercial terms

`REFUND_TERMS` states a conservative position (no automatic refund of the unused period, no fixed first-payment window,
setup fees reviewed case by case, no promised response time). Change them only by a commercial decision, then update
the sentences in `app/refund-cancellation/page.tsx` if the shape changes.

## Keeping the pages true

- `/security` lists only controls the code enforces (tenant isolation, role checks on the server, encryption in transit,
  encrypted integration secrets, time-limited support access, audit log). Do not add certifications or uptime claims.
- `/data-deletion` mirrors the product: leads archive for 30 days, Settings → Export, closure by request to the privacy contact.
- Update `SUBPROCESSORS` in `lib/legal.ts` in the same change that adds a provider that processes personal data.
