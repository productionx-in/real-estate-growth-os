// lib/marketing/solution-pages.ts — the words of the persona pages (/solutions/…) and the city and project-type pages
// (/crm/…). They render through the shared ProductPage template, so every capability they list comes from the capability
// register. The local pages say only what is locally true and checkable (the state RERA, the approving authority, the
// usual area unit) and what RE really does about it; they carry no market statistics and no customer claims.
import type { ProductPageContent } from '@/components/marketing/ProductPage'

type Page = Omit<ProductPageContent, 'path'>
const DEMO = { label: 'Book a demo', href: '/demo?plan=growth' }

export const SOLUTION_SLUGS = ['builders', 'plotting-developers', 'channel-partners'] as const
export type SolutionSlug = (typeof SOLUTION_SLUGS)[number]

export const SOLUTION_PAGES: Record<SolutionSlug, Page> = {
  builders: {
    metaTitle: 'CRM for Builders and Apartment Developers',
    metaDescription: 'A sales CRM for builders: every enquiry routed in seconds, tower-and-floor inventory, unit holds, site visits, bookings and channel partners in one system.',
    breadcrumb: 'For builders', eyebrow: 'For builders and apartment developers',
    h1: 'One system for every tower, every enquiry and every booking',
    intro: 'Enquiries arrive from your campaigns, portals and channel partners while the same flats are being shown by three people. RE keeps leads, teams, availability and bookings in one place, so the flat a buyer likes is the flat that is actually available.',
    primaryCta: DEMO,
    definition: { question: 'What does a builder need from a sales CRM?', answer: 'Fast, fair lead assignment; live availability by tower, floor and unit; holds that expire on their own; site visits tracked to booking; and a way to work with channel partners without losing control of who registered which buyer. RE is built around those five jobs.' },
    outcomes: [
      { title: 'The flat shown is the flat available', body: 'Availability by tower and floor changes the moment a unit is held or booked, for your team and for the partners you share it with.' },
      { title: 'No enquiry waits', body: 'Rules choose the team, rotation chooses the person, and a lead nobody calls is escalated to a manager.' },
      { title: 'Partners without disputes', body: 'Partners register buyers; first registration wins, and conflicts with your own leads are flagged for review.' },
    ],
    workflow: { heading: 'From launch to handover of the booking', steps: [
      { title: 'Set up the project', body: 'Phases, towers, floors and units, with configuration, area, facing and price.' },
      { title: 'Connect the sources', body: 'Website forms, imports, and your own ad, portal and WhatsApp accounts.' },
      { title: 'Route and call', body: 'Each lead reaches the right team and the next person in turn, with reminders.' },
      { title: 'Visit and hold', body: 'Schedule the site visit, then hold a unit with a token and an expiry.' },
      { title: 'Cost sheet and booking', body: 'Generate the cost sheet from the unit, record the booking, and stock updates for everyone.' },
    ] },
    capabilityGroups: [
      { heading: 'Leads and teams', ids: ['lead_inbox', 'routing_rules', 'rotation', 'follow_ups'] },
      { heading: 'Towers, floors and units', ids: ['hierarchy', 'units', 'unit_blocking', 'bookings', 'documents'] },
      { heading: 'Partners and reporting', ids: ['project_sharing', 'buyer_registration', 'funnel', 'inventory_absorption'] },
    ],
    faq: [
      { q: 'Can we manage several towers and phases of one project?', a: 'Yes. Projects can have phases, towers, blocks and floors arranged to match the real structure, each with its own units.' },
      { q: 'Do partners see our prices?', a: 'Only if you choose. For each shared project you decide whether a partner sees nothing, availability only, or availability with prices.' },
      { q: 'Can we load our existing unit list?', a: 'Yes. Units load from a sheet and are checked before anything is saved.' },
    ],
    related: [
      { href: '/inventory-management', label: 'Inventory management', body: 'Projects, towers, floors and units.' },
      { href: '/channel-partner-management', label: 'Channel partner management', body: 'Share projects and review registrations.' },
      { href: '/solutions/plotting-developers', label: 'For plotting developers', body: 'Layouts, plot maps and plot-wise pricing.' },
    ],
  },
  'plotting-developers': {
    metaTitle: 'CRM for Plotting Developers and Layout Sales',
    metaDescription: 'A sales CRM for plotting ventures: interactive plot maps linked to inventory, plot sizes in Sq.Yds, Sq.Ft or Guntas, site visits, holds and channel partners.',
    breadcrumb: 'For plotting developers', eyebrow: 'For plotting ventures and layout developers',
    h1: 'Sell a layout from a map your whole team and every partner can trust',
    intro: 'A plotted venture is sold from a drawing. RE turns that drawing into an interactive plot map linked to your inventory, so a buyer, a telecaller and a channel partner all see the same plot, size, facing and status.',
    primaryCta: DEMO,
    definition: { question: 'How does RE handle plotted layouts?', answer: 'Your layout drawing is set up as a plot map: each plot is outlined and linked to its inventory unit. Plot sizes written as Sq.Yds, Sq.Ft or Guntas are read correctly, facing and road width are kept, and clicking a plot shows its status and price. RE’s team sets up the map with you from your drawing.' },
    outcomes: [
      { title: 'One map, one truth', body: 'A plot held or booked turns on the map at once for the team and for partners you share the layout with.' },
      { title: 'Plots, not just rows', body: 'Size, facing and road width sit with each plot, and the cost sheet is one tap from the plot.' },
      { title: 'Site visits that convert', body: 'Schedule the visit, share the plot link beforehand, and see when the buyer opens it.' },
    ],
    workflow: { heading: 'From layout drawing to booked plot', steps: [
      { title: 'Send the layout', body: 'A CAD or vector PDF, a scan, a brochure image, or a clear photo of a drawing. We set up the map with you.' },
      { title: 'Check the plots', body: 'Plot numbers, sizes and facing are read from the drawing and checked against your inventory before anything goes live.' },
      { title: 'Share the map', body: 'Your team and chosen partners open the same live map.' },
      { title: 'Hold and book', body: 'Hold a plot with a token and expiry, then record the booking.' },
    ] },
    capabilityGroups: [
      { heading: 'Layouts and plots', ids: ['units', 'inventory_status', 'inventory_import', 'unit_blocking', 'bookings'] },
      { heading: 'Leads and visits', ids: ['lead_inbox', 'routing_rules', 'site_visits', 'follow_ups'] },
      { heading: 'Partners', ids: ['project_sharing', 'price_permissions', 'buyer_registration'] },
    ],
    sections: [{ heading: 'Plot sizes the way your market writes them', paragraphs: [
      'Plots are written as Sq.Yds in some cities, Sq.Ft in others, and Guntas, Cents or Acres for land. RE reads all of these from a layout and keeps one consistent area for each plot, so a 30×40 site and a 133 Sq.Yds plot can sit in the same report.',
    ] }],
    faq: [
      { q: 'What can you set up a plot map from?', a: 'A CAD or vector PDF, a DXF file, a scanned layout, a brochure image, or a clear photo of a drawing. Clearer drawings need less checking; every map is reviewed with you before it is shared.' },
      { q: 'Does RE draw a new layout?', a: 'It traces and checks the layout you give it and shows a clean version of it. It does not design or approve layouts.' },
      { q: 'Can partners see the map?', a: 'Yes, for the layouts you share, with prices shown only if you allow it.' },
    ],
    related: [
      { href: '/crm/plot-and-land', label: 'CRM for plots and land', body: 'The plot and land sales workflow.' },
      { href: '/inventory-management', label: 'Inventory management', body: 'Projects, towers, floors and units.' },
      { href: '/solutions/channel-partners', label: 'For channel partners', body: 'Registrations and follow-ups across developers.' },
    ],
  },
  'channel-partners': {
    metaTitle: 'CRM for Channel Partners Selling Several Developers',
    metaDescription: 'A CRM for channel partners: register buyers with each developer, protect your registrations, follow up every buyer and keep your own client data.',
    breadcrumb: 'For channel partners', eyebrow: 'For channel partners and brokers',
    h1: 'Register the buyer, keep the buyer, and know where every deal stands',
    intro: 'You sell projects from several developers, each with its own rules and its own list of who registered whom. RE gives you one place for your buyers and follow-ups, and a clean way to register them with each developer, with your client data staying yours.',
    primaryCta: { label: 'Book a partner demo', href: '/demo?plan=growth' },
    definition: { question: 'What does a channel partner need from a CRM?', answer: 'A record of every buyer and every follow-up; a registration with each developer that is time-stamped and hard to dispute; the projects and availability each developer shares with you; and ownership of your own client data. RE gives an agency its own workspace and connects it to developers by partner code.' },
    outcomes: [
      { title: 'A registration you can point to', body: 'Register a buyer with a developer and get a timestamped record; the first registration wins for an agreed period.' },
      { title: 'Your buyers stay yours', body: 'Your workspace is separate from every developer’s; connecting to a developer shares only what you choose.' },
      { title: 'No follow-up forgotten', body: 'Reminders on every buyer, across every project you sell.' },
    ],
    workflow: { heading: 'A partner’s week in RE', steps: [
      { title: 'Connect to a developer', body: 'Use the developer’s partner code to be connected, and see the projects they share.' },
      { title: 'Keep your buyers in one list', body: 'Enquiries from your own sources, tagged and de-duplicated on phone number.' },
      { title: 'Register', body: 'Register a buyer for a project; the developer accepts or reviews a conflict.' },
      { title: 'Follow up and visit', body: 'Follow-up reminders and site visits for each buyer.' },
      { title: 'Book', body: 'Track the booking against the registration.' },
    ] },
    capabilityGroups: [
      { heading: 'Buyers and follow-ups', ids: ['lead_inbox', 'lead_tags_merge', 'follow_ups', 'site_visits'] },
      { heading: 'Working with developers', ids: ['partner_network', 'project_sharing', 'buyer_registration', 'commissions'] },
      { heading: 'Your data', ids: ['agency_ownership', 'tenant_isolation', 'roles'] },
    ],
    faq: [
      { q: 'Does the developer see all my buyers?', a: 'No. Only buyers you register with that developer are shared with them. The rest of your workspace stays private.' },
      { q: 'Do I need the developer to use RE?', a: 'Connecting through a partner code needs the developer to be on RE. Your own workspace for your buyers works either way.' },
      { q: 'Are commissions paid through RE?', a: 'No. RE keeps commission records against bookings; payouts are handled outside RE.' },
    ],
    related: [
      { href: '/agencies', label: 'For channel partner agencies', body: 'Buyers, follow-ups and developer relationships for agencies.' },
      { href: '/channel-partner-management', label: 'Channel partner management', body: 'How developers and partners work together in RE.' },
      { href: '/resources/channel-partner-buyer-registration', label: 'Guide: buyer registration', body: 'A fair, auditable way to settle conflicts.' },
    ],
  },
}

export const LOCAL_SLUGS = ['hyderabad', 'bengaluru', 'chennai', 'plot-and-land'] as const
export type LocalSlug = (typeof LOCAL_SLUGS)[number]

const cityFaq = (city: string, unit: string) => [
  { q: `Does RE work for developers and agencies in ${city}?`, a: `Yes. RE is used from any phone browser or computer and is not tied to a city. This page covers what is specific to selling in ${city}: ${unit}` },
  { q: 'Can we load our existing leads and units?', a: 'Yes. Leads import from a CSV or Excel export and units from a sheet, both checked before anything is saved.' },
  { q: 'Is there local support?', a: 'We run demos and onboarding over video and phone. Ask for a walkthrough on your own projects.' },
]
const cityRelated = [
  { href: '/solutions/plotting-developers', label: 'For plotting developers', body: 'Layouts, plot maps and plot-wise pricing.' },
  { href: '/solutions/builders', label: 'For builders', body: 'Towers, floors, holds and bookings.' },
  { href: '/solutions/channel-partners', label: 'For channel partners', body: 'Registrations and follow-ups across developers.' },
]
const cityCaps: ProductPageContent['capabilityGroups'] = [
  { heading: 'What a sales team here uses most', ids: ['lead_inbox', 'rotation', 'follow_ups', 'site_visits'] },
  { heading: 'Inventory and partners', ids: ['units', 'unit_blocking', 'project_sharing', 'buyer_registration'] },
]

export const LOCAL_PAGES: Record<LocalSlug, Page> = {
  hyderabad: {
    metaTitle: 'Real Estate CRM in Hyderabad for Developers and Channel Partners',
    metaDescription: 'A real estate CRM for Hyderabad: plot and apartment inventory in Sq.Yds, HMDA and DTCP layouts, TGRERA-registered projects, site visits and channel partners.',
    breadcrumb: 'CRM in Hyderabad', eyebrow: 'Real estate CRM · Hyderabad',
    h1: 'A sales CRM for Hyderabad’s layouts, towers and channel partners',
    intro: 'Hyderabad sells open plots and gated communities as much as apartments, mostly priced in square yards and mostly through channel partners. RE keeps plot-wise inventory, partner registrations and site visits in one place.',
    primaryCta: DEMO,
    definition: { question: 'What should a real estate CRM handle in Hyderabad?', answer: 'Plot-wise inventory priced per square yard, projects registered with TGRERA (the Telangana real estate regulator), layouts approved by HMDA or DTCP, a large channel-partner network that needs clean buyer registration, and weekend site visits. RE covers each of these.' },
    outcomes: [
      { title: 'Plots in Sq.Yds, end to end', body: 'Plot sizes and price per Sq.Yd stay consistent from the layout map to the cost sheet.' },
      { title: 'Partner-heavy selling, under control', body: 'Partners register buyers; first registration wins and conflicts are reviewed, not argued over in chat groups.' },
      { title: 'Weekend site visits tracked', body: 'Schedule, confirm and record visits, then see which converted to a booking.' },
    ],
    capabilityGroups: cityCaps,
    sections: [{ heading: 'What is specific to Hyderabad', paragraphs: [
      'Projects are registered with TGRERA, and open-plot layouts are typically approved by HMDA or DTCP. RE keeps the RERA number and approvals on each project so your team quotes them the same way every time.',
      'Plots are usually quoted in square yards. RE reads Sq.Yds from your layout and keeps one consistent area for each plot.',
    ] }],
    faq: cityFaq('Hyderabad', 'plots in Sq.Yds, TGRERA registration, HMDA and DTCP layouts, and partner-led selling.'),
    related: cityRelated,
  },
  bengaluru: {
    metaTitle: 'Real Estate CRM in Bengaluru for Developers and Channel Partners',
    metaDescription: 'A real estate CRM for Bengaluru: apartment and site inventory, K-RERA registered projects, BDA and BMRDA layouts, khata-aware notes, site visits and channel partners.',
    breadcrumb: 'CRM in Bengaluru', eyebrow: 'Real estate CRM · Bengaluru',
    h1: 'A sales CRM for Bengaluru’s apartments, sites and channel partners',
    intro: 'Bengaluru buyers compare many projects across the city and ask about khata, approvals and K-RERA before they visit. RE keeps those details on each project, routes every enquiry fast, and tracks the visit through to booking.',
    primaryCta: DEMO,
    definition: { question: 'What should a real estate CRM handle in Bengaluru?', answer: 'Apartment inventory by tower and floor, sites sold by dimension (such as 30×40 and 40×60 feet), projects registered with K-RERA (the Karnataka regulator), approvals from authorities like BDA and BMRDA, and fast follow-up on enquiries from buyers comparing several projects. RE covers each of these.' },
    outcomes: [
      { title: 'Quick first call', body: 'A buyer comparing projects goes to the next person in rotation within seconds, and a missed lead is escalated.' },
      { title: 'Project facts on every project', body: 'Keep the K-RERA number, approvals and specifications on the project, so every salesperson answers the same way.' },
      { title: 'Sites and apartments together', body: 'Towers and floors for apartments, and dimension-wise sites for layouts, in one inventory.' },
    ],
    capabilityGroups: cityCaps,
    sections: [{ heading: 'What is specific to Bengaluru', paragraphs: [
      'Projects are registered with K-RERA, and layouts are approved by authorities such as BDA or BMRDA. Buyers also ask about khata. RE holds the RERA number and approvals on each project; keep khata notes in the project’s specifications.',
      'Sites are described by dimension, such as 30×40 feet, and land by Guntas and Acres. RE reads these from a layout and converts them to one area.',
    ] }],
    faq: cityFaq('Bengaluru', 'sites by dimension, land in Guntas and Acres, K-RERA registration, and buyers who compare many projects.'),
    related: cityRelated,
  },
  chennai: {
    metaTitle: 'Real Estate CRM in Chennai for Developers and Channel Partners',
    metaDescription: 'A real estate CRM for Chennai: apartment and plot inventory in Sq.Ft, Grounds and Cents, TNRERA registered projects, CMDA and DTCP approvals, site visits and partners.',
    breadcrumb: 'CRM in Chennai', eyebrow: 'Real estate CRM · Chennai',
    h1: 'A sales CRM for Chennai’s apartments, plots and channel partners',
    intro: 'Chennai sells apartments by the square foot and plots by the ground and the cent, with approvals from CMDA or DTCP. RE keeps each project’s approvals and each plot’s size in one place, with leads, visits and partners alongside.',
    primaryCta: DEMO,
    definition: { question: 'What should a real estate CRM handle in Chennai?', answer: 'Apartment inventory by tower and floor, plots measured in square feet, Grounds or Cents, projects registered with TNRERA (the Tamil Nadu regulator), approvals from CMDA or DTCP, and a site-visit-led sales process with channel partners. RE covers each of these.' },
    outcomes: [
      { title: 'Plots in the units buyers use', body: 'Sq.Ft, Grounds and Cents are read from your layout and kept as one consistent area per plot.' },
      { title: 'Approvals on the project', body: 'Keep the TNRERA number and CMDA or DTCP approval details on each project for every salesperson to quote.' },
      { title: 'Visits and bookings tracked', body: 'Schedule, confirm and record site visits, then follow the buyer to booking.' },
    ],
    capabilityGroups: cityCaps,
    sections: [{ heading: 'What is specific to Chennai', paragraphs: [
      'Projects are registered with TNRERA, and approvals come from CMDA in the city limits or DTCP elsewhere. RE keeps these on each project.',
      'A ground is 2,400 square feet and a cent is about 435.6 square feet. RE understands both when reading a layout and converts them to one area.',
    ] }],
    faq: cityFaq('Chennai', 'plots in Grounds and Cents, TNRERA registration, CMDA and DTCP approvals, and site-visit-led selling.'),
    related: cityRelated,
  },
  'plot-and-land': {
    metaTitle: 'CRM for Plots and Land Sales',
    metaDescription: 'A CRM for selling plots and land: leads, plot maps linked to inventory, sizes in Sq.Yds, Sq.Ft, Guntas and Cents, site visits, holds, bookings and channel partners.',
    breadcrumb: 'CRM for plots and land', eyebrow: 'Real estate CRM · Plots and land',
    h1: 'A CRM for selling plots and land, from the first enquiry to the registration',
    intro: 'Plots and land sell differently from flats: buyers choose from a layout, compare size and facing, visit the site and decide over several trips. RE is built around that path.',
    primaryCta: DEMO,
    definition: { question: 'What is different about a CRM for plots and land?', answer: 'The inventory is a layout, not a tower. Each plot has a size in Sq.Yds, Sq.Ft, Guntas or Cents, a facing and a road width, and buyers pick from a map. The sales path is enquiry, site visit, hold, then booking, with channel partners bringing many of the buyers. RE keeps the map, the plots and that path together.' },
    outcomes: [
      { title: 'A live layout map', body: 'Plots are outlined on your layout and linked to inventory, so status is current for everyone.' },
      { title: 'Consistent sizes', body: 'Whatever unit a plot is written in, it is read and kept as one area, so reports add up.' },
      { title: 'Visits to bookings', body: 'Site visits, plot holds with expiry and bookings, tracked per buyer.' },
    ],
    workflow: { heading: 'How a plotted sale moves through RE', steps: [
      { title: 'Enquiry', body: 'From your website, campaigns and partners, de-duplicated on phone number.' },
      { title: 'Call and share', body: 'First call, then a link to the plot or layout.' },
      { title: 'Site visit', body: 'Scheduled and tracked, with check-in and outcome.' },
      { title: 'Hold', body: 'The plot is held with a token and expiry.' },
      { title: 'Booking', body: 'The booking is recorded and the map updates for everyone.' },
    ] },
    capabilityGroups: [
      { heading: 'Layouts and inventory', ids: ['units', 'inventory_status', 'inventory_import', 'unit_blocking', 'bookings'] },
      { heading: 'Leads and visits', ids: ['lead_inbox', 'follow_ups', 'site_visits', 'speed_to_lead'] },
      { heading: 'Partners', ids: ['project_sharing', 'buyer_registration', 'price_permissions'] },
    ],
    faq: [
      { q: 'Which area units does RE understand?', a: 'Sq.Yds, Sq.Ft, Sq.M, Guntas, Cents and Acres are read from layouts and written dimensions such as 30×40.' },
      { q: 'Can we sell farmland or open land, not only layouts?', a: 'Yes. Land parcels can be units in a project, with size, price and status like any other unit.' },
      { q: 'Does it handle channel partners?', a: 'Yes. You share a layout with partners and decide whether they see prices.' },
    ],
    related: cityRelated.slice(0, 3),
  },
}
