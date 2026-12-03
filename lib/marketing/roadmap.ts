// lib/marketing/roadmap.ts — the "Real Estate Growth OS" roadmap shown on the homepage and given to Rio. Every item
// carries its real status: 'live' only for what customers can use today. Keep in step with the product: an item
// moves to 'live' in the same PR that ships it (tests/website-claims.test.mjs checks the known ones).

export type RoadmapStatus = 'live' | 'needs_setup' | 'planned'
export interface RoadmapItem { text: string; status: RoadmapStatus }
export interface RoadmapStage { n: 1 | 2 | 3 | 4; name: string; when: string; summary: string; items: RoadmapItem[] }

export const STATUS_LABEL: Record<RoadmapStatus, string> = { live: 'Live', needs_setup: 'Live — connect your account', planned: 'Planned' }

export const ROADMAP: RoadmapStage[] = [
  {
    n: 1, name: 'Sales & live inventory CRM', when: 'Today',
    summary: 'What your sales team uses every day, live now.',
    items: [
      { text: 'Website forms, walk-ins, CSV import and webhooks / API', status: 'live' },
      { text: 'Meta and Google lead-form webhooks', status: 'needs_setup' },
      { text: 'Routing, fair rotation, follow-up reminders and escalation', status: 'live' },
      { text: '1-tap calling desk with callbacks and the last notes on screen', status: 'live' },
      { text: 'Live plot and flat inventory with holds and bookings', status: 'live' },
      { text: 'Cost sheets with PLC, loaded from live units', status: 'live' },
      { text: 'Zero-login channel-partner links with timestamped receipts', status: 'live' },
      { text: 'Reports with date ranges, MIS export and full data export', status: 'live' },
    ],
  },
  {
    n: 2, name: 'Maturity', when: 'Next',
    summary: 'More sources in, fewer manual steps.',
    items: [
      { text: 'E-mail-to-lead parser (portal and agency e-mails become leads)', status: 'planned' },
      { text: 'Direct 99acres and MagicBricks push APIs', status: 'planned' },
      { text: 'WhatsApp site-visit OTP and 9 PM daily brief', status: 'planned' },
    ],
  },
  {
    n: 3, name: 'Spatial & post-sales', when: 'Started',
    summary: 'Sell from the map, then look after the buyer.',
    items: [
      { text: 'Interactive plot maps linked to live inventory', status: 'live' },
      { text: 'Payment milestones on bookings', status: 'live' },
      { text: 'Demand letters and a buyer portal', status: 'planned' },
    ],
  },
  {
    n: 4, name: 'Growth OS', when: 'Later',
    summary: 'From every rupee of ad spend to every booking.',
    items: [
      { text: 'Ad spend traced through to bookings, by campaign', status: 'planned' },
      { text: 'Portfolio view across projects and cities', status: 'planned' },
    ],
  },
]

/** Plain text for Rio's knowledge. */
export function roadmapText(): string {
  return ROADMAP.map((s) => `Stage ${s.n} — ${s.name} (${s.when}): ${s.items.map((i) => `${i.text} [${STATUS_LABEL[i.status]}]`).join('; ')}.`).join('\n')
}
