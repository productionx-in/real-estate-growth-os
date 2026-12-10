// lib/marketing/comparison.ts — "RE vs a general-purpose CRM": the rows of the comparison table on the home page.
// The right-hand column describes what a typical general-purpose CRM needs for the same job; it names no product and is
// worded as "usually", because products differ. Every RE claim is tied to a capability id, so the register's status
// (needs your own account, partial, …) still limits what can be said; tests/marketing-comparison.test.mjs checks it.
import type { CapabilityId } from './capabilities'

export interface ComparisonRow { topic: string; re: string; generic: string; capability?: CapabilityId }

export const COMPARISON_VISIBLE = 8

export const COMPARISON_ROWS: ComparisonRow[] = [
  { topic: 'Projects, towers, floors and units', re: 'Built in, with configuration, area, facing, floor and price on every unit.', generic: 'Usually custom objects or a spreadsheet kept beside the CRM.', capability: 'units' },
  { topic: 'Holding a unit for a buyer', re: 'A hold with a token amount and an expiry, converted to a booking.', generic: 'Usually a note or a status someone has to remember to clear.', capability: 'unit_blocking' },
  { topic: 'Who works a new lead', re: 'Rules choose the team; fair rotation with daily caps and on-duty status chooses the person.', generic: 'Usually basic round-robin, or manual assignment.', capability: 'rotation' },
  { topic: 'A lead nobody called', re: 'Reminders, then escalation to a manager when a lead is not contacted in time.', generic: 'Usually tasks and reminders; escalation needs custom workflows.', capability: 'follow_ups' },
  { topic: 'Channel partner registrations', re: 'Partners register buyers; first registration wins, and conflicts go to a review.', generic: 'Usually a custom build, or a shared sheet and chat messages.', capability: 'buyer_registration' },
  { topic: 'What partners can see', re: 'Per project: nothing, availability only, or availability with prices.', generic: 'Usually all-or-nothing access to a record type.', capability: 'price_permissions' },
  { topic: 'Site visits', re: 'Schedule, reschedule, check in, complete or mark no-show, from the lead.', generic: 'Usually calendar events with no visit status.', capability: 'site_visits' },
  { topic: 'Cost sheets and documents', re: 'Generated from templates, from the unit the buyer is looking at.', generic: 'Usually prepared outside the CRM and attached.', capability: 'documents' },
  { topic: 'Speed to lead', re: 'Time to receive, assign and first call, by team and salesperson.', generic: 'Usually a custom report, if it can be built at all.', capability: 'speed_to_lead' },
  { topic: 'Leads from ads and portals', re: 'Meta, Google and portal leads arrive in RE once your own accounts are connected; we set it up with you.', generic: 'Usually through connectors or a third-party tool you add.', capability: 'meta_leads' },
  { topic: 'Plot layouts', re: 'Interactive plot maps linked to inventory, read from the layout drawing, with Sq.Yds, Sq.Ft and Guntas understood.', generic: 'Usually not available; plots are rows in a list.' },
  { topic: 'Funnel and source reports', re: 'Lead to visit to booking, and booking value by source.', generic: 'Usually generic pipeline reports without site visits or units.', capability: 'funnel' },
]
