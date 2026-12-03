# Pricing CMS (Console → Pricing)

Who: the **Platform Owner** and **platform admins** edit. **Finance** and **sales managers** can view. Every change
is written to the platform audit log.

## What you can change

| Area | Options |
|---|---|
| Website switch | Show amounts on the website or not ("Talk to us" everywhere); which cycle shows first; a note under the prices |
| Plans | Create a plan (developers or agencies); name, order, badge (e.g. Recommended), audience line, size line (e.g. 2 projects · 15 seats), button text, website features (each can be marked Coming soon), shown on the website or hidden, active (purchasable) or not |
| Pricing model | **Package + extra users** (₹X a month includes N users, ₹Y per extra user) · **Per user with a minimum** (₹Y per user, minimum N users, e.g. 5) · **Fixed package** (₹X for up to N users, no extras) · **Talk to us** (no amount; not purchasable) |
| Billing cycles | Monthly and/or annual. Annual price: set it directly, **% off** 12 months, or **months free**; or monthly only. Unticking monthly makes the plan annual-only |
| Other | One-time setup fee (shown on the website; invoiced separately), optionally **waived on annual billing**, max projects / units / leads, trial days, in-app feature list, a change note |
| Discounts | With a **code** (typed at checkout) or **automatic** (no code; the best matching offer applies). Percent or amount off; first invoice only, N billing periods, or for as long as the plan runs; for all plans or chosen ones; monthly, annual or both; start/end dates; use limit; optionally mentioned on the pricing page. Pause, resume or archive any time |

## Rules that protect customers

- **Saving prices creates a new version.** Customers keep the version and the contracted price they bought; only new
  purchases use the new price. Version history shows how many customers are on each version.
- A discount is used **once per workspace**. If a customer re-chooses a plan before paying, the earlier invoice is
  voided and its discount is released, so their code still works.
- A discount never brings an invoice below ₹1. GST is calculated on the discounted amount.
- Extra users on annual billing are charged for the same number of months as the base price (e.g. 2 months free →
  10 months), stored with the version and the subscription.

## Where it shows

- `/pricing` reads the catalogue (refreshed on every save and at least every 5 minutes). If it can't be read, the
  built-in plans are shown with "Talk to us".
- In-app **Billing** lists purchasable plans (a price for at least one cycle) and has a discount-code box.

## Notes for configuring

- Plan codes `free`, `starter`, `growth`, `enterprise`, `custom` (and `<those>_developer` / `_channel_partner`) are
  reserved for workspace provisioning. Use e.g. `starter_plan`, `enterprise_plan`; the display name can be anything.
- Leave a limit blank for unlimited. Leave trial days blank for no trial on that plan. (The in-app "Start free trial"
  uses the separate trial plans, which are not part of this catalogue.)
- Discount codes are typed by the customer at in-app checkout. They can't be restricted to particular customers; share
  restricted codes privately and set a use limit. Workspaces created by staff use commercial overrides instead.
- The demo form on the website lists the plans shown on /pricing.

## Console layout (redesign)

- **Status strip** at the top: *Public prices on website* switch (asks for confirmation before turning on), default
  billing (Annual / Monthly), the price footnote, and a link to the live `/pricing` page.
- **Tabs:** *Plans* (plans on the website in website order — move with the arrows; *Show on website* switch per plan;
  everything hidden or not for sale is folded into *Hidden / legacy plans*), *Discounts & codes* (one card per
  discount with a plain summary such as `HYDFOUNDER20 · 20% off first annual invoice · 0/10 used`; create and edit in a
  side panel), *Website preview* (the real `/pricing` cards as visitors see them, or with prices on).
- **Plan editor:** left — 1 Pricing & billing, 2 Limits & entitlements (blank = unlimited), 3 Website card & features;
  right — the plan's card exactly as `/pricing` renders it, and what a customer pays for 5 / 15 / 25 users. One save
  bar appears when something changes: website-only edits save without a new price version; prices, limits or in-app
  features create the next version, with an optional change note for the audit log.
- **Feature checklist:** one list, each item tagged *App + website*, *In-app only*, *Website only* or *Coming soon*.
  It is stored as before: in-app items on the price version, website items (with the coming-soon flag) on the plan.

The schema, API (`/api/platform/pricing`), versioning, audit and RLS are unchanged by the redesign.
