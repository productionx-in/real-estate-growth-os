// lib/site-content/defaults.ts — the approved public copy (as of #189), moved out of the pages. It is the fallback the
// website shows whenever Console → Website content has nothing published or can't be read, and it is what migration
// 20260127 seeded as version 1 of each page (tests/site-content.test.mjs checks the two are identical).
//
// Commercial claims that are not verified must never appear here (tests/website-claims.test.mjs); lead sources that
// need the customer's own account are listed separately from the ones that work out of the box.
import { PRODUCT_NAME } from '@/lib/brand'
import { ONBOARDING_FEE_INR, PRICES_PUBLISHED, formatInr } from '@/lib/marketing/pricing'
import type { GlobalContentT, ItemT, PageKey, PageContent, SectionPageContent, SectionT } from './schema'

const item = (title: string, body = '', href = '', label = ''): ItemT => ({ title, body, href, label })
const sec = (s: Partial<SectionT>): SectionT => ({ visible: true, eyebrow: '', headline: '', highlight: '', subheadline: '', body: '', items: [], cta: null, cta2: null, ...s })

const HOME: SectionPageContent = {
  seo: {
    title: `${PRODUCT_NAME} — The real estate CRM your sales team actually uses`,
    description: 'Live plot and flat inventory, 1-tap mobile calling, 10-second RERA cost sheets and zero-login channel partner links — a real estate CRM built for Indian developers.',
  },
  sections: {
    hero: sec({
      eyebrow: 'Stage 1 of the Real Estate Growth OS',
      headline: 'The Real Estate CRM Your Sales Team', highlight: 'Actually Uses.',
      subheadline: 'Live plot & flat inventory, 1-tap mobile calling, 10-second RERA cost sheets, and zero-login channel partner links — built for Indian real estate developers.',
      cta: { label: 'Book a 20-minute demo', href: '/demo' }, cta2: { label: 'Take the 2-minute tour', href: '/tour' },
      items: [item('Built for Indian real estate'), item('Set up with you'), item('Export all your data, any time')],
    }),
    sources: sec({
      headline: 'One inbox for every place buyers enquire',
      items: [item('Website forms'), item('Walk-ins & referrals'), item('CSV import'), item('Webhooks & API')],
    }),
    sourcesSetup: sec({
      subheadline: 'Connect with your own account — we set these up with you:',
      body: 'Meta, Google and WhatsApp need your business account connected; property portals need API access granted by the portal.',
      items: [item('Meta lead forms'), item('Google Ads lead forms'), item('WhatsApp Business'), item('99acres'), item('MagicBricks'), item('Housing.com')],
    }),
    problem: sec({
      eyebrow: 'The problem',
      headline: 'You pay for every lead. Too many are never called back in time.',
      subheadline: 'A buyer who fills a form is comparing three projects that evening. The developer who calls first gets the site visit. Here is where the time goes.',
      items: [
        item('Leads wait in five inboxes', 'Facebook, Google, three portals and the website each keep their own list. Someone has to check them all, every hour.'),
        item('“Who is calling this one?”', 'Leads get forwarded to a WhatsApp group. Two people call the same buyer, or nobody does.'),
        item('Follow-ups live in memory', 'The buyer said “call me Thursday”. Thursday is busy. The lead you paid for goes quiet.'),
      ],
    }),
    howItWorks: sec({
      eyebrow: 'How it works',
      headline: 'From form to first call, without anyone forwarding anything',
      items: [
        item('Capture', 'Connect your ad accounts, portals and website once. Every enquiry lands in one list, duplicates merged.'),
        item('Route', 'Your rules pick the team — by project, source or campaign — and the next salesperson in a fair rotation.'),
        item('Alert', 'The salesperson is notified the moment the lead is theirs, with the buyer’s details one tap away.'),
        item('Follow up', 'Follow-up reminders keep every promised call on the list, and a lead nobody contacts in time is escalated to a manager. Managers see every lead, who has it and why.'),
      ],
    }),
    modules: sec({
      eyebrow: 'One platform for the whole sale',
      headline: 'Fast for salespeople. Clear for managers. Fair for partners.',
      items: [
        item('Routing rules you can read', 'Plain-language rules like “Skyline Towers leads from Meta go to the Towers desk”. Checked top to bottom.'),
        item('Fair, adjustable rotation', 'Give senior closers a bigger share, cap leads per day, and let people switch themselves off duty for site visits.'),
        item('Returning buyers stay with their salesperson', 'When the same phone number enquires again, it goes back to whoever already knows them.'),
        item('Every assignment explained', 'Managers see which rule fired and why a person was chosen — no more arguments about who got the good leads.'),
        item('Built for developers and channel partners', 'Agencies have their own independent workspace and keep ownership of their buyers. Developers share chosen projects with partner agencies, who register buyers for review.'),
        item('Your data, locked to your company', 'Each company’s data is separated inside the database itself, not just hidden in the app. Inactive users lose access immediately.'),
      ],
    }),
    roadmap: sec({
      eyebrow: 'The Real Estate Growth OS',
      headline: 'Four stages. Stage 1 is live today.',
      subheadline: 'What you can use now, and what comes next — each item marked for what it is.',
    }),
    audiences: sec({
      items: [
        item('For developers and builders', 'Campaign leads answered, sales teams in control, live inventory by tower and floor, site visits, bookings and the partner network — across every project.', '/developers', 'RE for developers'),
        item('For channel partner agencies', 'Your own workspace for buyers and follow-ups, connections with every developer you sell for, shared project inventory and buyer registrations on record.', '/agencies', 'RE for agencies'),
      ],
    }),
    migration: sec({
      eyebrow: 'Migration and onboarding',
      headline: `Moving to ${PRODUCT_NAME}? Let’s make it simple.`,
      body: 'Coming from another CRM, spreadsheets or WhatsApp groups, we plan the move with you. It starts with an assessment of your current system and data, so you know exactly what moves and how before anything changes.',
      cta: { label: 'How migration works', href: '/migration' },
      items: [
        item('Assessment first', 'We review your current setup and a sample export, and agree the migration scope in writing.'),
        item('Leads, projects and inventory', 'Leads and contacts imported from your exports; projects and unit inventory set up with you.'),
        item('A guided transition', 'Workflows configured, teams trained, and RE run alongside your current tools until you are ready.'),
      ],
    }),
    finalCta: sec({
      headline: 'Start with a 90-day paid pilot',
      body: 'Prove it on one project, then grow into Growth (2 projects, 15 seats) or Pro Multi-Project (4 projects, 25 seats). Archive Hold keeps your records between launches, and your data is always yours to export.',
      cta: { label: 'See plans', href: '/pricing' }, cta2: { label: 'Request a consultation', href: '/demo?interest=consultation' },
    }),
    faq: sec({
      headline: 'Questions buyers ask us',
      items: [
        item('How long does setup take?', 'We set it up with you: connect your lead sources, create your teams and routing rules, and import your existing leads. How long it takes depends mainly on how many sources you connect and whether they need third-party approval (Meta, Google, portals).'),
        item('We already use a CRM. Can we move to RE?', 'Yes. We start with an assessment of your current system and a sample of your data, then plan the import of leads and contacts, project and inventory setup, workflows and team onboarding with you. Many teams run RE alongside their current tools during the transition.'),
        item('What does RE include besides lead management?', 'Projects and property inventory with holds and bookings, site visits, channel partner sharing and buyer registration, sales analytics, roles and an audit log — in the same platform as your leads.'),
        item('What happens to a lead when nobody is available?', 'It stays unassigned instead of going to someone who is off duty or over their daily limit, and your managers are notified straight away.'),
        item('Who owns the data?', 'You do. Channel-partner agencies have their own independent workspace and own their leads.'),
      ],
    }),
  },
}

const PRICING: SectionPageContent = {
  seo: {
    title: `Pricing and packages — ${PRODUCT_NAME}`,
    description: 'RE plans for Indian real estate developers, sized by the projects you sell and the size of your team, with a full data export on every plan.',
  },
  sections: {
    header: sec({
      eyebrow: 'Pricing',
      headline: 'Plans that grow with your projects',
      subheadline: 'A base for your team plus a band for the projects you are selling. Start with a paid pilot on one project; keep your records on Archive Hold between launches.',
    }),
    included: sec({
      headline: 'Every plan includes',
      items: [
        item('Every lead source', 'No charge per form or per connected account; enquiries from connected sources are always saved.'),
        item('A login for every user', 'Every salesperson, manager and admin has their own login — no shared accounts.'),
        item('Setup done with you', PRICES_PUBLISHED ? `Source connections, routing and training. ${formatInr(ONBOARDING_FEE_INR)} one-time.` : 'Source connections, routing, inventory setup and training, planned with you.'),
        item('Usage only where it costs us', 'WhatsApp message charges set by Meta are passed through. Nothing else is metered.'),
      ],
    }),
    roi: sec({
      headline: 'What are slow responses costing you?',
      subheadline: 'Move the sliders to match your business. Most developers are surprised by the first number.',
    }),
    faq: sec({
      headline: 'Pricing questions',
      items: [
        item('How do we find the right plan?', 'Tell us how many projects you are selling and how many people are on the sales team. You can start with the 90-day paid pilot on one project, with a target agreed up front, and move to Growth or Pro with all your data.'),
        item('What is Archive Hold?', 'For the time between a sold-out project and your next launch. Every lead, booking and document stays in RE, read-only, and the owner can export everything. Switch back to Growth or Pro when the next project goes live.'),
        item('What counts as a user?', 'Anyone who signs in: salespeople, managers and admins. Deactivated users free their seat straight away.'),
        item('Can we change team size later?', 'Yes. Add users at any time; extra users are charged from the date they are added.'),
        item('Are prices inclusive of GST?', 'No. Prices are quoted in Indian rupees and exclude GST, which is shown separately on every invoice.'),
        item('We are a channel-partner agency working with a developer on RE. Do we pay?', 'Yes — each agency has its own workspace and its own plan (RE for Agencies), and your buyers stay yours. A developer partnering with you does not pay for your workspace, and you do not pay for theirs.'),
      ],
    }),
    finalCta: sec({ body: 'Still deciding?', cta: { label: 'Book a 20-minute demo', href: '/demo' } }),
  },
}

const INVENTORY: SectionPageContent = {
  seo: {
    title: 'Real Estate Inventory Management Software for Developers',
    description: 'Manage projects, towers, floors and units with live availability, unit holds, bookings and audit history. Inventory management software for Indian developers.',
  },
  sections: {
    hero: sec({
      eyebrow: 'Real estate inventory management',
      headline: 'One current inventory for every project, tower, floor and unit',
      body: 'RE keeps your property inventory in one place, structured the way your projects are built. Sales teams, managers and channel partners see the same availability, units are held and booked through controlled steps, and every change is recorded.',
      cta: { label: 'See inventory in a demo', href: '/demo' },
    }),
    definition: sec({
      headline: 'What is real estate inventory management software?',
      body: 'Real estate inventory management software keeps a developer’s saleable units — apartments, villas, plots, offices or shops — in a structured, single record with each unit’s configuration, area, price and status (available, on hold, booked or sold). It replaces shared spreadsheets so that everyone selling a project works from the same availability, double-selling is prevented, and the history of every unit is auditable.',
    }),
    outcomes: sec({
      items: [
        item('No more “is this unit still available?”', 'Availability changes the moment a unit is held, booked or released, so nobody quotes a unit that went yesterday.'),
        item('Holds that expire on their own terms', 'A unit held for a buyer carries a token amount and an expiry, and is either converted to a booking or released — not forgotten.'),
        item('Partners see what you choose', 'Share a project with partner agencies and decide whether they see nothing, availability only, or availability with prices.'),
      ],
    }),
    workflow: sec({
      headline: 'How inventory works in RE',
      subheadline: 'From project setup to a sold unit, each step is a controlled action rather than an edit to a shared sheet.',
      items: [
        item('Set up the project', 'Create the project with its category (apartments, villas, plots, commercial or mixed use), RERA number, approvals, dates, amenities and specifications.'),
        item('Build the structure', 'Arrange phases, towers, blocks, floors or clusters to mirror the real project, in the order you sell them.'),
        item('Load the units', 'Add units one by one or import a sheet of hundreds. Each unit has its number, configuration (for example 2 BHK or 3 BHK), carpet and built-up areas, facing, floor, parking and price. The import is validated before anything is saved.'),
        item('Sell from live availability', 'Sales teams filter the inventory table or use the visual floor-by-floor view, and match units to a buyer’s recorded requirements.'),
        item('Hold, book and release', 'Hold a unit for a buyer with a token amount and an expiry; convert it to a booking or release it. Status changes follow allowed transitions, so a sold unit cannot quietly become available again.'),
        item('Track and report', 'Every status change is kept with who made it and when. Absorption — available, blocked, booked and sold — is reported per organisation.'),
      ],
    }),
    details: sec({
      items: [
        item('Built for how Indian developers structure projects', 'An apartment project is phases, towers and floors; a plotted development is phases, streets and plots; a commercial project mixes offices, retail and showrooms. RE lets each project take its own shape instead of forcing every project into the same template, and keeps the unit attributes that matter for each category — carpet and super built-up area for apartments, plot dimensions, road width and corner plots for plotted developments.\n\nInventory is part of the same system as leads, site visits and bookings, so a booking updates availability and a salesperson can see what is available while talking to the buyer.'),
        item('Pricing visibility and permissions', 'Each unit can carry its price. Inside your organisation, access follows the roles you assign. For channel partners, visibility is set per shared project: nothing, availability without prices, or availability with prices. New shares default to availability without prices.'),
      ],
    }),
    faq: sec({
      items: [
        item('Can we import our existing inventory sheet?', 'Yes. Bulk import validates every row — duplicates, missing fields and invalid values are reported before anything is saved. During onboarding we help map your sheet to RE’s fields.'),
        item('Which statuses can a unit have?', 'Available, on hold, blocked, booked and sold. Changes follow allowed transitions and are recorded in the unit’s history.'),
        item('Does RE handle plotted developments and commercial projects?', 'Yes. Projects can be apartments, villas and gated communities, plotted developments, commercial or mixed use, and each keeps the attributes relevant to its category.'),
        item('Can channel partners see our inventory?', 'Only for projects you share with them, and only at the visibility you choose: none, availability only, or availability with prices.'),
        item('Does RE manage payment schedules and demand letters?', 'RE records bookings and the booking amount received. Post-sales collections such as payment schedules and demand letters are not part of RE today.'),
      ],
    }),
  },
}

const TOUR: SectionPageContent = {
  seo: {
    title: `Product tour — see ${PRODUCT_NAME} with sample data`,
    description: 'Try RE with sample data: the daily dashboard, leads, routing, inventory, a live 3D plot map, sales calculators and calendar sync. No sign-up.',
  },
  sections: {
    intro: sec({
      eyebrow: 'Product tour · about 2 minutes',
      headline: `See ${PRODUCT_NAME} the way your team will use it`,
      subheadline: 'Real screens with sample data, plus a live 3D plot map and calculators you can use. Tap the numbered dots, or use the arrow keys. Every name and number shown is fictional.',
    }),
    closing: sec({
      headline: 'Want to see it with your own projects?',
      body: 'We set up a walkthrough with your lead sources and inventory.',
      cta: { label: 'Book a demo', href: '/demo' }, cta2: { label: 'See pricing', href: '/pricing' },
    }),
  },
}

const GLOBAL: GlobalContentT = {
  announcement: { visible: false, text: '', cta: null },
  headerCta: { label: 'Book a demo', href: '/demo' },
  footer: {
    blurb: `${PRODUCT_NAME} is the real estate growth OS for real estate developers and channel partner agencies: leads, sales teams, projects and inventory, site visits, bookings and partner workflows in one platform.`,
    links: [],
  },
  expertWhatsapp: '',
  walkthroughUrl: '',
}

export const DEFAULTS: { [K in PageKey]: PageContent<K> } = { home: HOME, pricing: PRICING, inventory: INVENTORY, tour: TOUR, global: GLOBAL }
export const defaultContent = <K extends PageKey>(page: K): PageContent<K> => structuredClone(DEFAULTS[page])
