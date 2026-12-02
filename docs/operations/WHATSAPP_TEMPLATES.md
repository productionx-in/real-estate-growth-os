# WhatsApp templates for Meta approval — visit OTP and 9 PM brief

**Status:** drafted, ready to submit. Nothing is sent until both are **APPROVED** and the code paths below are
switched on. Founder action: submit in WhatsApp Manager (or with the Graph API payloads at the end).

## Which number sends them

Both templates go out from **RE's own WhatsApp Business Account (Production X)**, not from each customer's
connected number:

- One approval covers every workspace. Customer numbers would each need their own approval.
- The brief goes to RE's own customers (builders and owners), so it should come from RE.
- The OTP proves a buyer was physically at a visit for a channel-partner claim. A neutral sender the developer's
  rep can't control is the point.

## Before submitting: account checklist

| # | Item | Where | Notes |
|---|---|---|---|
| 1 | Production X **business verification** complete | Meta Business Suite → Security Centre | Needed for authentication templates and for scaling past the first message tier. |
| 2 | **WhatsApp Business Account** (WABA) for Production X | WhatsApp Manager | Separate from any test WABA. |
| 3 | Sender **phone number** registered, 2-step PIN set | WhatsApp Manager → Phone numbers | Must not be in use on the WhatsApp app. |
| 4 | **Display name** approved: `RE by Production X` | Phone number → Profile | Must match the brand on the website and privacy policy. |
| 5 | **Payment method** on the WABA | Business Settings → Payments | India pricing applies per delivered message (utility and authentication categories). |
| 6 | Business profile: website `https://re.productionx.in`, support e-mail, short description, logo | Phone number → Profile | |
| 7 | **Privacy policy** published and mentions WhatsApp messages | `/privacy` (see `LEGAL_PUBLICATION.md`) | Meta reviewers check this. |
| 8 | Opt-in captured before sending (see each template) | In RE | Required by WhatsApp Business policy. |
| 9 | Store `WHATSAPP_PLATFORM_PHONE_NUMBER_ID` and `WHATSAPP_PLATFORM_TOKEN` (system user, permanent) in Vercel | Vercel → Settings → Environment variables | Secrets: never in the repository. The names are proposed and set when the sending code ships. |

## Template 1 — buyer visit OTP

| Field | Value |
|---|---|
| Name | `re_visit_otp` |
| Category | **Authentication** |
| Languages | `en` (English). Add `hi` (Hindi) as a second translation of the same name if wanted. |
| Code delivery | **Copy code** button (works on every phone; one-tap autofill needs an Android app, which RE doesn't have) |
| Security recommendation | **On** (adds "For your security, do not share this code.") |
| Code expiry footer | **On**: 10 minutes |
| Button text | `Copy code` |

Meta fixes the wording of authentication templates. The buyer will see:

> **123456** is your verification code. For your security, do not share this code.
>
> _This code expires in 10 minutes._
>
> [ Copy code ]

**Sample value for review:** `{{1}}` = `482913`

**When it is sent (behaviour to build after approval):** at site-visit check-in, only when the visit's lead is
credited to a channel partner (active row in `lead_partner_attributions`). RE sends the code to the buyer's
number on the lead. The rep asks the buyer for it and enters it to confirm "buyer present". Six digits, hashed at
rest, 10-minute expiry, 5 attempts, at most 3 sends per visit. Without a confirmed code the visit still checks in,
but the partner's claim shows "not buyer-verified" to managers.

**Opt-in:** the buyer gives their number to the partner or developer for a site visit. The OTP is a one-off
message the buyer requests by being at the visit, which is the use Meta allows for authentication templates. No
marketing follows from it.

**Why Meta might reject it, and how to avoid that:** extra text in the body (none is possible here), or a display
name or business that is not verified. Use the default text exactly.

## Template 2 — 9 PM executive brief

| Field | Value |
|---|---|
| Name | `re_daily_brief` |
| Category | **Utility** (an update on the account holder's own business data, sent to a user who asked for it) |
| Language | `en` |
| Header | Text: `Daily brief — {{1}}` |
| Body | see below |
| Footer | `Reply STOP to turn off daily briefs` |
| Button | URL button `Open RE`, URL `https://re.productionx.in/{{1}}` (dynamic suffix = workspace slug) |

**Header sample:** `{{1}}` = `Skyline Developers`

**Body (positional variables; no variable at the very start or end, as Meta requires):**

```
Here is today's summary for {{1}}:

New leads: {{2}}
Answered within 5 minutes: {{3}}
Site visits completed: {{4}}
Units held: {{5}} · Units booked: {{6}}
Overdue follow-ups: {{7}}

Open RE for the details.
```

**Body samples for review:**

| Var | Meaning (from `lib/jobs/executive-brief.ts`) | Sample |
|---|---|---|
| `{{1}}` | Date, e.g. `2 Dec` | `2 Dec` |
| `{{2}}` | `newLeads` | `14` |
| `{{3}}` | `answeredPct` as `92%`, or `no new leads` | `92%` |
| `{{4}}` | `visits` | `6` |
| `{{5}}` | `held` | `3` |
| `{{6}}` | `booked` | `1` |
| `{{7}}` | `overdue` | `4` |

**Button sample:** `skyline-developers`

**When it is sent:** the existing nightly executive-brief job (`31 15 * * *` UTC = 9:01 PM IST, see `SCHEDULED_JOBS.md`) already builds the
brief and sends it in-app (`daily_brief` notification) and by e-mail (`executive_brief`). After approval, add
WhatsApp as a third channel: only to owners and admins who switch it on under **Settings → Notifications → Daily
brief on WhatsApp** and confirm their number. That switch is the opt-in record (time, user, number). "STOP"
replies turn it off through the existing inbound webhook.

**Why Meta might reject it, and how to avoid that:** promotional wording (keep it factual, with no offers or
"upgrade" lines), a body that is mostly variables (the fixed labels above keep the ratio acceptable), or a
variable at the start or end of the body.

## Graph API payloads (alternative to WhatsApp Manager)

`POST https://graph.facebook.com/v21.0/{WABA_ID}/message_templates`, with a system-user token that has
`whatsapp_business_management` (founder runs this; never paste the token into chat or the repository).

```json
{
  "name": "re_visit_otp",
  "language": "en",
  "category": "AUTHENTICATION",
  "components": [
    { "type": "BODY", "add_security_recommendation": true },
    { "type": "FOOTER", "code_expiration_minutes": 10 },
    { "type": "BUTTONS", "buttons": [ { "type": "OTP", "otp_type": "COPY_CODE", "text": "Copy code" } ] }
  ]
}
```

```json
{
  "name": "re_daily_brief",
  "language": "en",
  "category": "UTILITY",
  "components": [
    { "type": "HEADER", "format": "TEXT", "text": "Daily brief — {{1}}",
      "example": { "header_text": ["Skyline Developers"] } },
    { "type": "BODY",
      "text": "Here is today's summary for {{1}}:\n\nNew leads: {{2}}\nAnswered within 5 minutes: {{3}}\nSite visits completed: {{4}}\nUnits held: {{5}} · Units booked: {{6}}\nOverdue follow-ups: {{7}}\n\nOpen RE for the details.",
      "example": { "body_text": [["2 Dec", "14", "92%", "6", "3", "1", "4"]] } },
    { "type": "FOOTER", "text": "Reply STOP to turn off daily briefs" },
    { "type": "BUTTONS", "buttons": [
      { "type": "URL", "text": "Open RE", "url": "https://re.productionx.in/{{1}}", "example": ["skyline-developers"] } ] }
  ]
}
```

## After approval (engineering, tracked separately)

1. Platform sender module (`lib/integrations/whatsapp/platform.ts`) using the two environment variables; refuse
   to send when they are missing.
2. Visit OTP: migration for `site_visit_otps` (hashed code, expiry, attempts; service-role only, RLS on), the
   send and verify routes behind `authorizeOrgAccess`, check-in UI, and a "buyer-verified" badge on partner
   claims. Cross-tenant tests.
3. Brief: user preference plus opt-in record, a WhatsApp channel in `executiveBrief`, STOP handling, and
   delivery logging.
