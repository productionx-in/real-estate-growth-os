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
| Other | One-time setup fee (shown on the website; invoiced separately), max projects / units / leads, trial days, in-app feature list, a change note |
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
