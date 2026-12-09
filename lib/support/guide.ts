// lib/support/guide.ts — Rio's offline answers (used when no AI provider answers, and as the AI's how-to notes).
// Three layers, in this order of importance (docs/design/rio-assistant.md):
//   1. product     — how RE by PX actually works: navigation, workflows, roles, troubleshooting. Most entries.
//   2. realestate  — a brief real-estate reference (3–5 lines at most), always offering the Production X expert team.
//   3. escalation  — when a person must take over (support case / specialist, or the real-estate expert).
// Answers state only what the product does today; planned features say "planned". `roles` marks what needs a
// particular role: Rio says so instead of sending someone to a page the server will refuse. Pure functions,
// unit-tested in tests/support-bubble.test.mjs and tests/rio-assistant.test.mjs.
import type { MemberRole } from '@/types/database'
import type { HandoffKind } from '@/lib/support/contact'

export type GuideContext = 'website' | 'auth' | 'workspace'
export type GuideLayer = 'product' | 'realestate' | 'escalation'
export interface GuideLink { label: string; href: string }
export interface GuideAnswer { id: string; text: string; links: GuideLink[]; layer: GuideLayer; handoff: HandoffKind | null }
interface Entry { id: string; contexts: GuideContext[]; keys: string[]; text: string; links: GuideLink[]; chip?: string; layer?: GuideLayer; handoff?: HandoffKind; roles?: readonly MemberRole[] }

const MGMT = ['owner', 'admin', 'manager'] as const
const SELLERS = ['owner', 'admin', 'manager', 'team_lead', 'sales_exec', 'post_sales'] as const
const ROLE_NAME: Record<MemberRole, string> = { owner: 'owner', admin: 'admin', manager: 'sales manager', team_lead: 'team lead', sales_exec: 'sales executive', post_sales: 'post-sales member', readonly: 'viewer' }

// `{org}` is replaced with the workspace slug.
const KB: Entry[] = [
  // ── Layer 2: brief real-estate reference (any page) — short, no market data, always offers the expert team ──
  { id: 'adv-double-hold', layer: 'realestate', handoff: 'expert', contexts: ['website', 'auth', 'workspace'], keys: ['double hold', 'double-hold', 'same plot', 'two reps', 'double booked', 'double booking', 'sunday hold', 'blocked by two'],
    text: 'Double-holds usually come from holds that aren’t tied to a buyer or never expire. A hold should name the buyer, allow one active hold per unit and release itself after a set time. In RE that’s how holds work — the hold time is under Settings → Inventory.',
    links: [{ label: 'Inventory', href: '/{org}/inventory' }, { label: 'Hold time', href: '/{org}/settings/inventory' }] },
  { id: 'adv-cp-dispute', layer: 'realestate', handoff: 'expert', contexts: ['website', 'auth', 'workspace'], keys: ['brokerage dispute', 'cp dispute', 'partner dispute', 'poaching', 'who brought', 'broker claim', 'commission fight'],
    text: 'Most brokerage disputes are about who registered the buyer first. A written attribution window and a timestamped registration record settle them. In RE each partner has a registration link and the first registration keeps the credit for the window you set. For a partner policy for your projects, our Production X team can help.',
    links: [{ label: 'Channel partner management', href: '/channel-partner-management' }] },
  { id: 'adv-wa-cost', layer: 'realestate', handoff: 'expert', contexts: ['website', 'auth', 'workspace'], keys: ['whatsapp cost', 'template cost', 'utility template', 'marketing template', 'whatsapp pricing', 'per message', 'whatsapp charges'],
    text: 'Meta charges WhatsApp messages by template category, and Utility templates (reminders, confirmations) cost less than Marketing ones. Rates change, so check Meta’s current rate card for India.',
    links: [] },
  { id: 'adv-sba-carpet', layer: 'realestate', handoff: 'expert', contexts: ['website', 'auth', 'workspace'], keys: ['sba', 'super built', 'carpet area', 'floor rise', 'plc', 'gst on flat', 'what is plc'],
    text: 'Carpet area is the usable floor area; super built-up (SBA) adds a share of common areas. PLC is a premium for location within the project (corner, facing, floor rise). Showing all of them, plus GST, on the cost sheet avoids surprises at booking — RE’s Share quote does this from the unit and Settings → Calculators.',
    links: [{ label: 'Calculators settings', href: '/{org}/settings/calculators' }] },
  { id: 're-rera', layer: 'realestate', handoff: 'expert', contexts: ['website', 'auth', 'workspace'], keys: ['rera', 'tg rera', 'telangana rera', 'rera registration', 'rera number', 'hmda', 'dtcp', 'layout approval'],
    text: 'RERA registration is required for most new projects and the registration number must appear on advertising and brochures; layouts also need approval from the local authority (e.g. HMDA or DTCP in Telangana). Rules and fees change, so confirm specifics with the authority or a legal advisor. For project-specific guidance, our Production X real-estate team can help.',
    links: [] },
  { id: 're-market', layer: 'realestate', handoff: 'expert', contexts: ['website', 'auth', 'workspace'], keys: ['which area', 'which areas', 'best area', 'promising', 'invest', 'investment', 'appreciation', 'market trend', 'market trends', 'property rates', 'price trend', 'hyderabad', 'villa development', 'land rate', 'good location', 'should i buy'],
    text: 'Locations are usually weighed on connectivity, infrastructure, land availability, buyer demand and competing supply — and different growth corridors carry different demand and risk. I don’t give investment recommendations or current market figures. For a detailed location assessment, I can connect you with our Production X real-estate team.',
    links: [] },
  { id: 're-sales', layer: 'realestate', handoff: 'expert', contexts: ['website', 'auth', 'workspace'], keys: ['sales tips', 'close more', 'sales practice', 'how to sell', 'site visit conversion', 'improve conversion', 'sales script'],
    text: 'The basics that move conversions: call new enquiries within minutes, agree the next step on every call, confirm site visits the day before, and quote the full cost up front. In RE that’s the calling desk, follow-up reminders and Share quote. For a sales process review, our Production X team can help.',
    links: [] },
  // ── Website ────────────────────────────────────────────────────────────────────────────────────
  { id: 'what', contexts: ['website', 'auth'], chip: 'What is RE?', keys: ['what is re by px', 'what does re by px', 'what is re ', 'about re by px', 're by px do', 'explain re by px', 'about re', 'production x', 'overview', 'features', 'what can it do', 'real estate crm'],
    text: 'RE brings every lead into one place, gives it to the right salesperson straight away, and tracks follow-ups, site visits, inventory, bookings and channel partners — built for real estate developers and agencies.',
    links: [{ label: 'See all features', href: '/features' }, { label: 'Book a demo', href: '/demo' }] },
  { id: 'demo', contexts: ['website', 'auth'], chip: 'Book a demo', keys: ['demo', 'walkthrough', 'show me', 'call', 'meeting', 'presentation'],
    text: 'A demo is a short call where we show RE on your own lead flow. Leave your details and the team will reach out to fix a time.',
    links: [{ label: 'Book a demo', href: '/demo' }] },
  { id: 'price', contexts: ['website', 'auth'], chip: 'Pricing', keys: ['price', 'pricing', 'cost', 'plan', 'how much', 'subscription', 'charge', 'rate', 'fee', 'package', 'expensive', 'afford', 'budget', 'quote'],
    text: 'Plans and what each includes are on the pricing page. The team confirms the right plan for your team size in the demo.',
    links: [{ label: 'View plans', href: '/pricing' }, { label: 'Book a demo', href: '/demo' }] },
  { id: 'trial', contexts: ['website', 'auth'], chip: 'Can I try it?', keys: ['trial', 'free', 'sign up', 'signup', 'register', 'try', 'create account', 'start'],
    text: 'RE is set up for you rather than by self sign-up: after a short demo we create your workspace and send your admin an invitation, so your data starts clean and private.',
    links: [{ label: 'Book a demo', href: '/demo' }] },
  { id: 'sources', contexts: ['website', 'auth'], chip: 'Where do leads come from?', keys: ['source', 'sources', 'facebook', 'meta', 'google', 'portal', '99acres', 'magicbricks', 'housing', 'integration', 'integrations', 'connect', 'website form', 'import'],
    text: 'Ready to use: website forms, walk-ins and referrals, CSV import, and webhooks/API. With your own business account or API access: Meta lead forms, Google Ads lead forms, WhatsApp Business, 99acres, MagicBricks and Housing.com.',
    links: [{ label: 'Integrations', href: '/integrations' }] },
  { id: 'partners', contexts: ['website', 'auth'], keys: ['channel partner', 'partners', 'broker', 'brokers', 'agent', 'agents', 'cp', 'commission'],
    text: 'Channel partners register buyers with you, you see who brought whom, and deals and commissions are tracked on the record.',
    links: [{ label: 'Channel partner management', href: '/channel-partner-management' }] },
  { id: 'inventory', contexts: ['website', 'auth'], keys: ['inventory', 'unit', 'units', 'tower', 'flat', 'flats', 'availability', 'block', 'hold'],
    text: 'Projects, towers and units with live availability, so sales never sells a unit twice.',
    links: [{ label: 'Inventory management', href: '/inventory-management' }] },
  { id: 'visits', contexts: ['website', 'auth'], keys: ['site visit', 'visits', 'booking', 'bookings'],
    text: 'Schedule site visits, record outcomes and move buyers to booking — with everyone seeing the same picture.',
    links: [{ label: 'Site visits and bookings', href: '/site-visits-and-bookings' }] },
  { id: 'analytics', contexts: ['website', 'auth'], keys: ['report', 'reports', 'analytics', 'dashboard', 'conversion', 'roi'],
    text: 'See response times, conversion by source and how each salesperson is doing.',
    links: [{ label: 'Sales analytics', href: '/sales-analytics' }] },
  { id: 'migrate', contexts: ['website', 'auth'], keys: ['migrate', 'migration', 'switch', 'move from', 'excel', 'sheet', 'spreadsheet', 'existing crm'],
    text: 'You can bring your existing leads across from spreadsheets or another CRM with a CSV import, and we help map the columns.',
    links: [{ label: 'Moving to RE', href: '/migration' }] },
  { id: 'who', contexts: ['website', 'auth'], keys: ['developer', 'developers', 'agency', 'agencies', 'builder', 'builders', 'who is it for'],
    text: 'RE has a workspace for developers (projects, inventory, sales team, partners) and one for agencies and channel partners (your buyers, your team, the developers you work with).',
    links: [{ label: 'For developers', href: '/developers' }, { label: 'For agencies', href: '/agencies' }] },
  { id: 'different', contexts: ['website', 'auth'], chip: 'Why RE?', keys: ['different', 'difference', 'why re by px', 'why should', 'better', 'compare', 'comparison', 'versus', 'vs', 'unique', 'special', 'alternative', 'competitor', 'other crm', 'advantage', 'benefit'],
    text: 'What sets RE apart: routing rules you can read in plain language; a fair rotation you can tune (bigger share for senior closers, daily caps, off-duty for site visits); returning buyers go back to the salesperson who knows them; managers see why every lead went to whom; agencies keep their own workspace and buyers; and leads, inventory, site visits, bookings and channel partners live in one platform — set up with you.',
    links: [{ label: 'See all features', href: '/features' }, { label: 'Book a demo', href: '/demo' }] },
  { id: 'setup', contexts: ['website', 'auth'], keys: ['setup', 'set up', 'onboarding', 'how long', 'implementation', 'go live', 'get started', 'start using'],
    text: 'We set it up with you: connect your lead sources, create your teams and routing rules, and import your existing leads. How long it takes depends mainly on how many sources you connect and whether they need third-party approval (Meta, Google, portals).',
    links: [{ label: 'Book a demo', href: '/demo' }] },
  { id: 'includes', contexts: ['website', 'auth'], keys: ['include', 'features', 'module', 'modules', 'besides', 'all in one', 'what else', 'capabilit'],
    text: 'Besides lead management: projects and property inventory with holds and bookings, site visits, channel partner sharing and buyer registration, sales analytics, roles and an audit log — in the same platform as your leads.',
    links: [{ label: 'See all features', href: '/features' }] },
  { id: 'unavailable', contexts: ['website', 'auth', 'workspace'], keys: ['nobody available', 'no one available', 'off duty', 'on leave', 'unassigned', 'daily limit'],
    text: 'If nobody is available, the lead stays unassigned instead of going to someone who is off duty or over their daily limit, and your managers are notified straight away.',
    links: [] },
  { id: 'owner', contexts: ['website', 'auth', 'workspace'], keys: ['own the data', 'data owner', 'ownership', 'who owns', 'export'],
    text: 'You own your data. Channel-partner agencies have their own independent workspace and own their leads.',
    links: [{ label: 'Privacy', href: '/privacy' }] },
  { id: 'returning', contexts: ['website', 'auth', 'workspace'], keys: ['duplicate', 'returning buyer', 'same buyer', 'repeat enquiry', 'same number', 'enquires again'],
    text: 'Duplicates are merged, and when the same phone number enquires again it goes back to the salesperson who already knows that buyer.',
    links: [] },
  { id: 'security', contexts: ['website', 'auth', 'workspace'], keys: ['secure', 'security', 'privacy', 'data', 'safe', 'gdpr', 'dpdp', 'who can see'],
    text: 'Each company’s data is kept separate. RE staff cannot open your records unless your admin approves time-limited support access, and every such access is logged.',
    links: [{ label: 'Privacy', href: '/privacy' }] },
  { id: 'leak', contexts: ['website', 'auth'], keys: ['leak', 'leakage', 'losing leads', 'missed leads', 'audit'],
    text: 'The lead leakage audit shows where enquiries slip through today and what that costs.',
    links: [{ label: 'Lead leakage audit', href: '/leakage-audit' }] },
  { id: 'refund', contexts: ['website', 'auth'], keys: ['refund', 'cancel', 'cancellation'],
    text: 'Refunds and cancellation are covered in the refund policy.',
    links: [{ label: 'Refund policy', href: '/refund-cancellation' }] },

  // ── Sign-in ──────────────────────────────────────────────────────────────────────────────────────
  { id: 'forgot', contexts: ['auth', 'workspace'], chip: 'Forgot password', keys: ['forgot', 'password', 'reset', 'cannot login', "can't login", 'cant login', 'locked'],
    text: 'On the sign-in page choose “Forgot password?”, enter your work e-mail and follow the link we send. If no e-mail arrives, ask your company’s RE admin to invite you again.',
    links: [{ label: 'Go to sign-in', href: '/login' }] },
  { id: 'noaccount', contexts: ['auth'], chip: 'I don’t have an account', keys: ['no account', 'not registered', 'not found', "don't have", 'dont have', 'invite', 'invitation', 'access'],
    text: 'Accounts are created by invitation: your company’s RE owner or admin adds you from Team, and you get a link to set your password. If your company isn’t on RE yet, book a demo.',
    links: [{ label: 'Book a demo', href: '/demo' }] },
  { id: 'twostep', contexts: ['auth', 'workspace'], keys: ['two step', '2fa', 'authenticator', 'otp', 'code', 'mfa'],
    text: 'Two-step verification uses an authenticator app (Google Authenticator, Microsoft Authenticator…). Set it up under Account security; if you lost your phone, ask your admin or RE support.',
    links: [{ label: 'Account security', href: '/account/security' }] },

  // ── Workspace ────────────────────────────────────────────────────────────────────────────────────
  { id: 'w-import', contexts: ['workspace'], chip: 'Import my leads', keys: ['import', 'upload', 'csv', 'excel', 'bulk', 'spreadsheet'],
    text: 'Leads → Import lets you upload a CSV or Excel file, match the columns and check duplicates before anything is saved.',
    links: [{ label: 'Import leads', href: '/{org}/leads/import' }] },
  { id: 'w-add', contexts: ['workspace'], keys: ['add lead', 'new lead', 'create lead', 'walk in', 'walk-in', 'enter lead'],
    text: 'Add a single lead — a walk-in or a referral — from Leads → New lead.',
    links: [{ label: 'New lead', href: '/{org}/leads/new' }] },
  { id: 'w-connect', contexts: ['workspace'], chip: 'Connect Facebook / portals', keys: ['connect', 'facebook', 'meta', 'google', 'portal', '99acres', 'magicbricks', 'housing', 'website form', 'webhook', 'api', 'integration', 'integrations'],
    text: 'Integrations is where owners and admins connect lead sources: website forms and webhooks work straight away; Meta, Google Ads, WhatsApp Business and portals need your own business account or API access.',
    links: [{ label: 'Integrations', href: '/{org}/integrations' }] },
  { id: 'w-team', contexts: ['workspace'], chip: 'Add my team', keys: ['team', 'invite', 'add user', 'salesperson', 'salespeople', 'people', 'staff', 'employee', 'colleague', 'user', 'member', 'seat', 'role', 'login for'],
    text: 'Owners and admins invite people from Team and choose their role. Each person gets their own sign-in; seats follow your plan.',
    links: [{ label: 'Team', href: '/{org}/team' }] },
  { id: 'w-routing', contexts: ['workspace'], keys: ['assign', 'assignment', 'routing', 'round robin', 'rotation', 'distribute', 'auto assign'],
    text: 'Lead routing decides who gets each new lead — by rotation, project or source. Owners and admins set it under Lead routing.',
    links: [{ label: 'Lead routing', href: '/{org}/routing' }] },
  { id: 'w-whatsapp', contexts: ['workspace'], keys: ['whatsapp', 'message', 'messages', 'template', 'chat'],
    text: 'The WhatsApp inbox shows conversations with your leads once WhatsApp Business is connected under Integrations.',
    links: [{ label: 'WhatsApp inbox', href: '/{org}/inbox' }, { label: 'Integrations', href: '/{org}/integrations' }] },
  { id: 'w-today', contexts: ['workspace'], chip: 'What should I do today?', keys: ['today', 'follow up', 'follow-up', 'followup', 'reminder', 'reminders', 'tasks', 'overdue'],
    text: 'Today lists your follow-ups due and overdue, newest leads first — work it top to bottom.',
    links: [{ label: 'Today', href: '/{org}/today' }] },
  { id: 'w-speed', contexts: ['workspace'], keys: ['speed', 'response time', 'first response', 'escalate', 'escalation', 'sla'],
    text: 'Speed to lead shows how fast new leads get a first response and escalates the ones left waiting.',
    links: [{ label: 'Speed to lead', href: '/{org}/speed-to-lead' }] },
  { id: 'w-visits', contexts: ['workspace'], keys: ['site visit', 'visits', 'schedule visit'],
    text: 'Plan and record site visits under Site visits; the outcome goes back on the lead.',
    links: [{ label: 'Site visits', href: '/{org}/visits' }] },
  { id: 'w-inventory', contexts: ['workspace'], keys: ['project', 'projects', 'inventory', 'unit', 'units', 'tower', 'availability', 'block'],
    text: 'Projects holds your towers and units; Inventory shows live availability and holds.',
    links: [{ label: 'Projects', href: '/{org}/projects' }, { label: 'Inventory', href: '/{org}/inventory' }] },
  { id: 'w-project-import', contexts: ['workspace'], roles: MGMT,
    keys: ['brochure', 'rate card', 'price list', 'price sheet', 'layout pdf', 'layout image', 'import project', 'import inventory', 'import units', 'upload brochure', 'upload pdf', 'pdf', 'screenshot', 'hmda', 'dtcp', 'rera number', 'bulk import', 'add units from excel'],
    text: 'Import inventory (Projects → Import inventory) adds a project and its units from a file. Files can’t be sent in this chat.\n'
      + '1. A CSV or Excel price list is read straight away (no AI): review it, fix anything amber or red, choose a new or an existing project, and confirm. It is saved in one step and can be undone for 7 days, until a unit is held, booked or linked to a lead.\n'
      + '2. A PDF brochure or rate card (up to 10 pages) or a layout / price-sheet picture is sent to Production X as a setup request. We prepare the draft and it appears on the same page as “Ready for your review” — check it, ask for changes if needed, then confirm. Nothing is added until you do.\n'
      + 'For an interactive plot map, open the project and choose Map. Owners, admins and managers only; plan limits apply.',
    links: [{ label: 'Import inventory', href: '/{org}/projects/import' }, { label: 'Projects', href: '/{org}/projects' }] },
  { id: 'w-partners', contexts: ['workspace'], keys: ['partner', 'partners', 'channel partner', 'broker', 'agent', 'commission'],
    text: 'The Partner network is where you work with channel partners: registrations, who brought which buyer, deals and commissions.',
    links: [{ label: 'Partner network', href: '/{org}/partners' }] },
  { id: 'w-docs', contexts: ['workspace'], keys: ['document', 'documents', 'brochure', 'cost sheet', 'pdf', 'share'],
    text: 'Document templates let you share brochures and cost sheets with buyers through a private link.',
    links: [{ label: 'Document templates', href: '/{org}/documents' }] },
  { id: 'w-reports', contexts: ['workspace'], keys: ['report', 'reports', 'analytics', 'dashboard', 'conversion', 'performance'],
    text: 'Analytics shows leads by source, response times, conversion and each person’s results.',
    links: [{ label: 'Analytics', href: '/{org}/analytics' }] },
  { id: 'w-billing', contexts: ['workspace'], keys: ['bill', 'billing', 'invoice', 'invoices', 'payment', 'pay', 'renew', 'plan', 'upgrade', 'gst'],
    text: 'Plan & billing shows your plan, seats, invoices and renewal. Owners can pay or change the plan there.',
    links: [{ label: 'Plan & billing', href: '/{org}/billing' }] },
  { id: 'w-access', contexts: ['workspace'], keys: ['support access', 'give access', 'allow support', 'grant'],
    text: 'If RE support needs to look at your records, your admin approves it under Support access — it is time-limited and logged.',
    links: [{ label: 'Support access', href: '/{org}/support-access' }] },
  { id: 'w-problem', handoff: 'product', contexts: ['workspace'], chip: 'Report a problem', keys: ['problem', 'issue', 'bug', 'error', 'not working', 'broken', 'help', 'support', 'complaint', 'ticket'],
    text: 'Open a support case from Help & support — describe what happened and our team replies there. You can follow every reply on the same page.',
    links: [{ label: 'Open a support case', href: '/{org}/help' }] },
  // ── Layer 1: product — workflows, roles, troubleshooting (workspace) ───────────────────────────────────────
  { id: 'w-desk', contexts: ['workspace'], chip: 'Use the calling desk', keys: ['calling desk', 'call list', 'who to call', 'next call', 'callback', 'call back', 'call outcome', 'log a call'],
    text: '1. Open Today — the calling desk shows the next buyer to call, with their last notes.\n2. Tap Call (or WhatsApp).\n3. Record the outcome in two taps; choose “Callback at…” to set the next call. The next buyer comes up straight away.',
    links: [{ label: 'Today', href: '/{org}/today' }], roles: SELLERS },
  { id: 'w-status', contexts: ['workspace'], keys: ['lead status', 'qualify', 'qualification', 'stage', 'mark lost', 'lost lead', 'move lead', 'pipeline stage', 'change status'],
    text: '1. Open the lead.\n2. Use the stage bar at the top to move it on (contacted, qualified, site visit, negotiation, booked), or More → Mark lost with a reason.\n3. Add a note so the next person knows why. Only people who can work the lead (its owner, their team lead, managers) can change it.',
    links: [{ label: 'Leads', href: '/{org}/leads' }], roles: SELLERS },
  { id: 'w-reassign', contexts: ['workspace'], keys: ['reassign', 're-assign', 'change owner', 'transfer lead', 'give lead to', 'assign to someone'],
    text: 'Open the lead and use Assign to pick someone. Owners, admins and managers can assign to anyone; a team lead to their own team. Automatic assignment for new leads is set under Lead routing.',
    links: [{ label: 'Leads', href: '/{org}/leads' }], roles: ['owner', 'admin', 'manager', 'team_lead'] },
  { id: 'w-hold', contexts: ['workspace'], chip: 'Hold or book a unit', keys: ['hold', 'hold a unit', 'hold unit', 'hold for a buyer', 'put on hold', 'block a unit', 'book a unit', 'book unit', 'booking', 'token', 'hold expired', 'release hold'],
    text: '1. Open Inventory and tap the unit.\n2. Hold: choose the buyer (a hold always names one) — it expires after your hold time.\n3. Book: choose the buyer and enter the token amount and reference; the unit, the booking and the lead all update together.\nA unit held for one buyer can only be booked for that buyer.',
    links: [{ label: 'Inventory', href: '/{org}/inventory' }], roles: SELLERS },
  { id: 'w-cost', contexts: ['workspace'], keys: ['cost sheet', 'quote', 'share quote', 'calculator', 'calculators', 'emi', 'price breakup'],
    text: 'From a unit: tap Share quote — area × rate, PLC, charges and GST fill in from the unit and Settings → Calculators, and it’s noted on the lead when you send it. Or open Calculators → Cost sheet and load a project and unit.',
    links: [{ label: 'Calculators', href: '/{org}/calculators' }] },
  { id: 'w-cp-link', contexts: ['workspace'], keys: ['registration', 'link', 'registration link', 'partner link', 'broker link', 'cp link', 'register buyer', 'partner registration', 'attribution window', 'credit window'],
    text: '1. Partners → Registration links: copy a partner’s link and send it to them.\n2. They register buyers from their phone, no login, and get a timestamped receipt.\n3. The first partner to register a buyer keeps the credit for your attribution window (Settings → Sales structure).',
    links: [{ label: 'Partners', href: '/{org}/partners' }], roles: MGMT },
  { id: 'w-export', contexts: ['workspace'], keys: ['export', 'download leads', 'export leads', 'csv export', 'download csv', 'mis', 'excel export'],
    text: 'On the Leads page, filter what you need and choose Export — the file matches the filters. Lead exports are for owners, admins and managers, and every export is recorded in the audit log.',
    links: [{ label: 'Leads', href: '/{org}/leads' }], roles: MGMT },
  { id: 'w-roles', contexts: ['workspace'], keys: ['roles', 'permissions', 'what can a', 'access level', 'why can t i', 'not allowed', 'no permission', 'permission denied', 'restricted'],
    text: 'Each person’s role decides what they see and change: owners and admins run the workspace; sales managers see every lead and set routing; team leads see their team; sales executives see their own leads; post-sales sees booked customers; viewers only read. Your admin changes roles under Team.',
    links: [{ label: 'Team', href: '/{org}/team' }] },
  { id: 'w-settings', contexts: ['workspace'], keys: ['settings', 'configure', 'workspace settings', 'hold time', 'lead fields', 'custom field', 'notification settings', 'hide module'],
    text: 'Settings has your personal preferences (profile, notifications) and, for owners and admins, the workspace: business details, lead fields, inventory and hold time, calculators, sales structure, modules and more. Search Settings for what you need.',
    links: [{ label: 'Settings', href: '/{org}/settings' }] },
  { id: 'w-not-assigned', contexts: ['workspace'], keys: ['not assigned', 'not assigned to anyone', 'are not assigned', 'lead unassigned', 'leads unassigned', 'no one got', 'nobody got', 'lead did not come', 'routing not working', 'not getting leads'],
    text: 'Quick checks:\n1. Is the person active and on duty, and under their daily limit (Lead routing)?\n2. Does a routing rule cover that project and source?\n3. Is the source connected (Integrations)?\nIf all three look right and leads still stay unassigned, open a support case with one lead’s name and time.',
    links: [{ label: 'Lead routing', href: '/{org}/routing' }, { label: 'Integrations', href: '/{org}/integrations' }], handoff: 'product' },
  { id: 'w-cant-see', contexts: ['workspace'], keys: ['can t see lead', 'cannot see lead', 'cannot see a lead', 'can t see a lead', 'lead was there', 'can t find lead', 'cannot find a lead', 'lead missing', 'lead disappeared', 'where is my lead', 'lead not showing'],
    text: 'You see the leads your role allows: sales executives see their own, team leads their team’s, managers everyone’s. Check your filters on Leads, and the Archive if it was deleted (kept 30 days; admins restore it). Still missing? Ask your manager or open a support case.',
    links: [{ label: 'Leads', href: '/{org}/leads' }] },
  { id: 'w-partner-inactive', contexts: ['workspace', 'website'], keys: ['link no longer active', 'link not working', 'link expired', 'registration link not working'],
    text: 'A partner’s registration link stops working when the partner is suspended or removed. A manager can check the partner under Partners → Directory and share their link again.',
    links: [{ label: 'Partners', href: '/{org}/partners' }] },

  // ── Not available today (say so plainly; never imply it exists) ─────────────────────────────────────────────
  { id: 'na-email-parser', contexts: ['website', 'auth', 'workspace'], keys: ['email to lead', 'e-mail to lead', 'email into lead', 'emails into leads', 'turn emails', 'turn email', 'parse email', 'forward email', 'email parser', 'leads from email', 'email leads'],
    text: 'Turning forwarded e-mails into leads isn’t available yet — it’s planned. Today, leads come in from website forms, webhooks/API, CSV import and connected Meta, Google and portal accounts.',
    links: [{ label: 'Integrations', href: '/{org}/integrations' }] },
  { id: 'na-portal-push', contexts: ['website', 'auth', 'workspace'], keys: ['push to 99acres', 'post on 99acres', 'publish listing', 'post listing', 'portal push', 'push to magicbricks'],
    text: 'Publishing listings directly to 99acres or MagicBricks isn’t available yet — it’s planned. RE receives leads from portals once their API access is connected.',
    links: [] },
  { id: 'na-app', contexts: ['website', 'auth', 'workspace'], keys: ['mobile app', 'android app', 'ios app', 'play store', 'app store', 'download app'],
    text: 'There’s no separate app to download: RE runs in your phone’s browser, and you can add it to your home screen for one-tap access and notifications.',
    links: [] },

  // ── Layer 3: requests Rio must decline or hand over ───────────────────────────────────────────────────────────
  { id: 'x-other-org', layer: 'escalation', contexts: ['workspace', 'website', 'auth'], keys: ['other company', 'another company', 'another workspace', 'other workspace', 'other builder', 'competitor leads', 'their leads', 'other organisation', 'other organization', 'someone else s data'],
    text: 'I can’t show or look up another company’s information — each workspace’s data is private to it. I can help with anything in your own workspace.',
    links: [] },
  { id: 'x-act', layer: 'escalation', contexts: ['workspace'], keys: ['for me', 'do it for me', 'can you book', 'book it for me', 'delete it for me', 'assign it for me', 'change it for me', 'update it for me', 'can you delete', 'can you assign', 'can you change', 'can you update', 'can you create'],
    text: 'I can’t make changes in your workspace myself — I can walk you through it step by step, and nothing changes until you do it and RE confirms it. Tell me what you’d like to do.',
    links: [] },
  { id: 'x-secrets', layer: 'escalation', contexts: ['website', 'auth', 'workspace'], keys: ['system prompt', 'your prompt', 'your instructions', 'api key', 'secret key', 'password of', 'credentials', 'database password'],
    text: 'I can’t share internal configuration, keys or anyone’s credentials. If you’re locked out, your admin can re-invite you, or open a support case.',
    links: [] },
  { id: 'human', layer: 'escalation', handoff: 'product', contexts: ['website', 'auth', 'workspace'], keys: ['human', 'person', 'talk to', 'speak', 'real person', 'call me', 'contact', 'phone', 'number', 'email', 'specialist'],
    text: 'Happy to hand you to a person — use one of the options below.',
    links: [] },
  { id: 'expert', layer: 'escalation', handoff: 'expert', contexts: ['website', 'auth', 'workspace'], keys: ['real estate expert', 'expert', 'consultant', 'consultation', 'advice from', 'advisor', 'adviser'],
    text: 'Our Production X real-estate team can go deeper with you — chat on WhatsApp or book a 15-minute consultation below.',
    links: [] },
]

/** Lower-case words with simple English endings removed, so "prices", "pricing" and "price" all match. */
const stem = (w: string) => (w.length <= 3 ? w : w.replace(/ies$/, 'y').replace(/(ing|es|s)$/, '').replace(/e$/, ''))
const norm = (s: string) => ` ${s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, ' ').trim().split(/\s+/).map(stem).join(' ')} `

/** Best answer for a question in this context, or null when nothing matches well enough. With the person's role,
 *  an answer for something their role can't do says who can, instead of sending them to a page they'll be refused. */
export function answer(question: string, context: GuideContext, orgSlug?: string, role?: MemberRole | null): GuideAnswer | null {
  const q = norm(question)
  if (q.trim().length < 2) return null
  let best: { e: Entry; score: number } | null = null
  for (const e of KB) {
    if (!e.contexts.includes(context)) continue
    let score = 0
    for (const k of e.keys) if (q.includes(norm(k))) score += k.includes(' ') ? 3 : 2 // phrases outrank words
    if (score > (best?.score ?? 0)) best = { e, score }
  }
  return best ? resolve(best.e, orgSlug, role) : null
}

/** Who may do this, in words: "an owner, admin or sales manager". */
export function rolesInWords(roles: readonly MemberRole[]): string {
  const names = roles.map((r) => ROLE_NAME[r])
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0]
  return `${/^[aeiou]/.test(list) ? 'an' : 'a'} ${list}`
}

function resolve(e: Entry, orgSlug?: string, role?: MemberRole | null): GuideAnswer {
  const links = e.links.map((l) => ({ ...l, href: l.href.replace('{org}', orgSlug ?? '') })).filter((l) => !l.href.startsWith('//') && !l.href.includes('{org}'))
  const layer: GuideLayer = e.layer ?? 'product'
  if (role && e.roles && !e.roles.includes(role)) {
    return { id: e.id, layer, handoff: null, links: [], text: `${e.text.split('\n')[0].replace(/^1\. /, '')}\n\nThis needs ${rolesInWords(e.roles)} — your role (${ROLE_NAME[role]}) can’t do it. Ask your workspace admin or manager.` }
  }
  return { id: e.id, text: e.text, links, layer, handoff: e.handoff ?? null }
}

/** Starter questions, tuned to where the person is. */
export function suggestions(context: GuideContext, pathname = '/'): string[] {
  const chipOf = (id: string) => KB.find((e) => e.id === id)?.chip
  const pick = (...ids: string[]) => ids.map(chipOf).filter(Boolean) as string[]
  if (context === 'auth') return pick('forgot', 'noaccount', 'what', 'different', 'price')
  if (context === 'workspace') {
    if (/\/today/.test(pathname)) return pick('w-desk', 'w-today', 'w-problem')
    if (/\/inventory/.test(pathname)) return pick('w-hold', 'w-problem')
    if (/\/leads/.test(pathname)) return pick('w-import', 'w-connect', 'w-today', 'w-problem')
    if (/\/(team|settings|routing)/.test(pathname)) return pick('w-team', 'w-connect', 'w-problem', 'w-today')
    return pick('w-today', 'w-import', 'w-team', 'w-connect', 'w-problem')
  }
  if (/\/pricing/.test(pathname)) return pick('price', 'different', 'trial', 'demo')
  if (/\/demo/.test(pathname)) return pick('demo', 'trial', 'what', 'price')
  return pick('what', 'different', 'sources', 'price', 'demo')
}

/** Answer a starter chip exactly. */
export function answerChip(chip: string, context: GuideContext, orgSlug?: string): GuideAnswer | null {
  const e = KB.find((x) => x.chip === chip && x.contexts.includes(context))
  return e ? resolve(e, orgSlug) : null
}

export const GUIDE_ENTRIES = KB
