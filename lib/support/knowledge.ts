// lib/support/knowledge.ts — everything Rio (the AI guide) is allowed to know about RE, in one document.
// Built only from what RE already publishes: the homepage (FAQ, steps, features, lead sources — kept word for
// word, checked by tests/rio-ai.test.mjs), the package list in lib/marketing/pricing.ts, and how the product works
// (lib/support/guide.ts). Prices appear only once they are published (NEXT_PUBLIC_PRICES_PUBLISHED).
import { REQUEST_PLANS, PRICES_PUBLISHED, ONBOARDING_FEE_INR, TRUST_BADGES, formatInr } from '@/lib/marketing/pricing'
import { roadmapText } from '@/lib/marketing/roadmap'
import { GUIDE_ENTRIES } from '@/lib/support/guide'
import { MEMBER_ROLES, ROLE_DESCRIPTIONS, ROLE_LABELS } from '@/lib/auth/permissions'

/** Pages Rio may link to on the website (and from sign-in pages). */
export const WEBSITE_LINKS: Record<string, string> = {
  '/': 'Home', '/features': 'All features', '/pricing': 'Plans', '/demo': 'Book a demo', '/developers': 'For developers',
  '/agencies': 'For agencies', '/integrations': 'Integrations', '/channel-partner-management': 'Channel partner management',
  '/inventory-management': 'Inventory management', '/site-visits-and-bookings': 'Site visits and bookings',
  '/sales-analytics': 'Sales analytics', '/sales-operations': 'Sales operations', '/real-estate-crm': 'Real estate CRM',
  '/migration': 'Moving to RE', '/leakage-audit': 'Lead leakage audit', '/resources': 'Guides',
  '/contact': 'Contact', '/privacy': 'Privacy', '/terms': 'Terms', '/refund-cancellation': 'Refund & cancellation', '/data-deletion': 'Data deletion', '/security': 'Security', '/disclaimer': 'Disclaimer', '/about': 'About',
  '/login': 'Sign in', '/account/security': 'Account security',
}
/** Workspace pages ("/{org}/…") Rio may link to inside a workspace. */
export const WORKSPACE_LINKS: Record<string, string> = {
  '': 'Home', '/today': 'Today', '/leads': 'Leads', '/leads/new': 'New lead', '/leads/import': 'Import leads',
  '/inbox': 'WhatsApp inbox', '/visits': 'Site visits', '/projects': 'Projects', '/inventory': 'Inventory',
  '/documents': 'Document templates', '/calculators': 'Calculators', '/sales': 'Sales & partners', '/analytics': 'Analytics', '/team': 'Team', '/partners': 'Partner network',
  '/routing': 'Lead routing', '/speed-to-lead': 'Speed to lead', '/integrations': 'Integrations', '/settings': 'Settings',
  '/billing': 'Plan & billing', '/audit-log': 'Audit log', '/support-access': 'Support access', '/help': 'Help & support',
}

// Homepage content, word for word (tests/rio-ai.test.mjs keeps these in step with app/page.tsx).
const HOME = {
  promise: 'The Real Estate CRM Your Sales Team Actually Uses.',
  summary: 'Live plot & flat inventory, 1-tap mobile calling, 10-second RERA cost sheets, and zero-login channel partner links — built for Indian real estate developers.',
  sourcesReady: ['Website forms', 'Walk-ins & referrals', 'CSV import', 'Webhooks & API'],
  sourcesWithSetup: ['Meta lead forms', 'Google Ads lead forms', 'WhatsApp Business', '99acres', 'MagicBricks', 'Housing.com'],
  problems: [
    ['Leads wait in five inboxes', 'Facebook, Google, three portals and the website each keep their own list. Someone has to check them all, every hour.'],
    ['“Who is calling this one?”', 'Leads get forwarded to a WhatsApp group. Two people call the same buyer, or nobody does.'],
    ['Follow-ups live in memory', 'The buyer said “call me Thursday”. Thursday is busy. The lead you paid for goes quiet.'],
  ],
  steps: [
    ['Capture', 'Connect your ad accounts, portals and website once. Every enquiry lands in one list, duplicates merged.'],
    ['Route', 'Your rules pick the team — by project, source or campaign — and the next salesperson in a fair rotation.'],
    ['Alert', 'The salesperson is notified the moment the lead is theirs, with the buyer’s details one tap away.'],
    ['Follow up', 'Follow-up reminders keep every promised call on the list, and a lead nobody contacts in time is escalated to a manager. Managers see every lead, who has it and why.'],
  ],
  features: [
    ['Routing rules you can read', 'Plain-language rules like “Skyline Towers leads from Meta go to the Towers desk”. Checked top to bottom.'],
    ['Fair, adjustable rotation', 'Give senior closers a bigger share, cap leads per day, and let people switch themselves off duty for site visits.'],
    ['Returning buyers stay with their salesperson', 'When the same phone number enquires again, it goes back to whoever already knows them.'],
    ['Every assignment explained', 'Managers see which rule fired and why a person was chosen — no more arguments about who got the good leads.'],
    ['Built for developers and channel partners', 'Agencies have their own independent workspace and keep ownership of their buyers. Developers share chosen projects with partner agencies, who register buyers for review.'],
    ['Your data, locked to your company', 'Each company’s data is separated inside the database itself, not just hidden in the app. Inactive users lose access immediately.'],
  ],
  faq: [
    ['How long does setup take?', 'We set it up with you: connect your lead sources, create your teams and routing rules, and import your existing leads. How long it takes depends mainly on how many sources you connect and whether they need third-party approval (Meta, Google, portals).'],
    ['We already use a CRM. Can we move to RE?', 'Yes. We start with an assessment of your current system and a sample of your data, then plan the import of leads and contacts, project and inventory setup, workflows and team onboarding with you. Many teams run RE alongside their current tools during the transition.'],
    ['What does RE include besides lead management?', 'Projects and property inventory with holds and bookings, site visits, channel partner sharing and buyer registration, sales analytics, roles and an audit log — in the same platform as your leads.'],
    ['What happens to a lead when nobody is available?', 'It stays unassigned instead of going to someone who is off duty or over their daily limit, and your managers are notified straight away.'],
    ['Who owns the data?', 'You do. Channel-partner agencies have their own independent workspace and own their leads.'],
  ],
}
export const HOME_CONTENT = HOME

function packages() {
  return REQUEST_PLANS.map((p) => {
    const price = !PRICES_PUBLISHED ? 'Price: shared by the team in a demo (public prices are not published yet).'
      : p.monthlyInr === null ? 'Price: on request.'
        : `Price: ${formatInr(p.monthlyInr)} a month or ${formatInr(p.annualInr ?? 0)} a year, excluding GST, with ${p.includedUsers} users included and ${formatInr(p.extraUserInr ?? 0)} a month per extra user.`
    return `- ${p.name}${p.limits ? ` (${p.limits})` : ''} — for ${p.audience}. ${price}\n  Includes: ${p.features.filter((f) => !f.soon).map((f) => f.text).join('; ')}.`
  }).join('\n')
}

/** The full knowledge document given to the model. Stable text (no dates), so it caches well. */
export function buildKnowledge(): string {
  const line = (e: (typeof GUIDE_ENTRIES)[number]) => {
    const who = e.roles ? ` [needs: ${e.roles.map((r) => ROLE_LABELS[r]).join(', ')}]` : ''
    return `- ${e.text.replace(/\n/g, ' ')}${who} (${e.links.map((l) => `${l.label}: ${l.href}`).join(', ') || 'no link'})`
  }
  const how = GUIDE_ENTRIES.filter((e) => e.contexts.includes('workspace') && (e.layer ?? 'product') === 'product' && !e.id.startsWith('na-')).map(line).join('\n')
  const unavailable = GUIDE_ENTRIES.filter((e) => e.id.startsWith('na-')).map((e) => `- ${e.text}`).join('\n')
  const reference = GUIDE_ENTRIES.filter((e) => e.layer === 'realestate').map((e) => `- ${e.text.replace(/\n/g, ' ')}`).join('\n')
  const roles = MEMBER_ROLES.map((r) => `- ${ROLE_LABELS[r]}: ${ROLE_DESCRIPTIONS[r]}`).join('\n')
  return `# RE by PX — Rio's knowledge, in three layers

# LAYER 1 — PRODUCT KNOWLEDGE (primary: always use this for anything about RE by PX)

## What RE is
${HOME.promise}
${HOME.summary}
Made by Production X. Built for Indian real estate, for developers (builders) and channel-partner agencies (brokers). Set up with you.

## Problems it solves
${HOME.problems.map(([t, b]) => `- ${t}: ${b}`).join('\n')}

## How it works
${HOME.steps.map(([t, b], i) => `${i + 1}. ${t} — ${b}`).join('\n')}

## What makes RE different (say these, never compare by naming other products)
${HOME.features.map(([t, b]) => `- ${t}: ${b}`).join('\n')}
- One platform for the whole sale: leads, sales teams, projects and inventory, site visits, bookings and channel partners, instead of separate tools.
- Set up with you rather than left to self-service: sources connected, teams and routing rules created, existing leads imported.

## Live in RE today (say these are available now)
- Calling desk (Today): the next buyer to call, one-tap call / WhatsApp, two-tap call outcome, callback reminders.
- Live inventory for plots, villas and apartments: availability by project, holds tied to a named buyer that expire automatically (24–48 h, set by the workspace) with a 2-hour warning, and bookings recorded with the buyer, token and payment reference — so every count agrees.
- Share quote from any unit: area × rate with standard charges, taxes and PLC (corner, facing, floor rise) filled in, sent on WhatsApp and noted on the lead.
- Channel partners: a no-login registration link per broker (/b/CODE) and tagged plot-map links (?cp=CODE), with an attribution lock (45 days by default, 7–180 in Settings → Sales structure); the first broker keeps the buyer, every registration gets a timestamped receipt, and a later broker sees a conflict notice instead of overwriting the credit. /cp/CODE and /b?cp=CODE open the same registration page.
- Lead capture: website forms, Meta and Google lead forms, webhooks and API, CSV import; leads export for managers.
- Interactive plot map (paid add-on per project), site visits with check-in, calendars, reports, roles and an audit log.

## Planned, not live yet (say "planned", never "available")
- Direct push to property portals (99acres, MagicBricks) — Stage 2. Reading leads from forwarded portal e-mails (e-mail-to-lead parser) — planned, not live.

## Roadmap: the Real Estate Growth OS (each item marked Live, Live once your account is connected, or Planned)
${roadmapText()}

## Lead sources
Ready to use: ${HOME.sourcesReady.join(', ')}.
Need your own business account or API access first: ${HOME.sourcesWithSetup.join(', ')}. Never say these work without setup.

## Packages (developer plans: hybrid base + project band; agencies have their own plan)
${packages()}
Commitments on every plan: ${TRUST_BADGES.map((b) => `${b.title} — ${b.body}`).join(' ')}
${PRICES_PUBLISHED ? `One-time onboarding: ${formatInr(ONBOARDING_FEE_INR)}, excluding GST.` : 'Do not state or estimate any price, discount or fee: prices are not published yet. Offer a demo or the plans page.'}

## Frequently asked
${HOME.faq.map(([q, a]) => `Q: ${q}\nA: ${a}`).join('\n')}

## Getting started and accounts
- There is no self sign-up: after a demo, RE creates the company's workspace and the admin receives an invitation. The admin then invites the team from Team, each with a role and their own sign-in.
- Forgot password: on the sign-in page choose "Forgot password?" and follow the e-mailed link; if no e-mail arrives, ask the company's RE admin to invite you again.
- Two-step verification uses an authenticator app; set it up under Account security.
- Developers and agencies sign in to separate kinds of workspace; someone in several workspaces chooses one after signing in.

## Data, privacy and support
- Each company's data is separated inside the database. RE staff cannot open a customer's records unless the customer's admin approves time-limited support access, and every such access is logged.
- Inside a workspace, problems are reported from Help & support as a support case; replies arrive on the same page.
- Refunds and cancellation: see the refund policy page.

## Roles and permissions (what each role can do; the server enforces these)
${roles}

## Using a workspace: how-to and troubleshooting (paths start with the workspace, e.g. /acme/leads)
${how}

## Not available today (say so plainly; offer what exists instead)
${unavailable}

# LAYER 2 — BASIC REAL-ESTATE REFERENCE (secondary: brief answers only)
Answer in about 3–5 lines, then offer the Production X real-estate team. No current market figures, no investment
recommendations, no legal certainty. Example notes:
${reference}

# LAYER 3 — HUMAN ESCALATION (Production X)
- Product support (handoff product_support): something in RE by PX the known steps don't fix, a suspected bug, account access, billing disputes, or the person asks for a person. Options shown: Open a support case (in a workspace) and Talk to a Production X Specialist.
- Real-estate guidance (handoff real_estate_expert): the person wants more than a brief overview — location assessment, project or partner strategy, legal/RERA structuring, pricing strategy. Options shown: Chat with our Real Estate Expert on WhatsApp and Book a 15-minute consultation.
- Never type phone numbers, e-mail addresses or booking links: the chat shows the configured ones.
`
}
