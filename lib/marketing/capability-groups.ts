// lib/marketing/capability-groups.ts — how the capability register is grouped for the explorer on /features. Every shown
// capability must be in exactly one group (tests/marketing-explorer.test.mjs), so a new capability cannot be forgotten.
import type { CapabilityId } from './capabilities'

export interface CapabilityGroup { id: string; label: string; blurb: string; ids: CapabilityId[]; page?: { href: string; label: string } }

export const CAPABILITY_GROUPS: CapabilityGroup[] = [
  { id: 'leads', label: 'Leads and CRM', blurb: 'Capture every enquiry once, keep its history, and match it to what the buyer wants.',
    ids: ['lead_inbox', 'website_forms', 'csv_import', 'api_webhooks', 'meta_leads', 'google_leads', 'portal_leads', 'whatsapp', 'rio_buyer_brief', 'lead_stages', 'lead_tags_merge', 'lead_requirements', 'documents'], page: { href: '/real-estate-crm', label: 'Real estate CRM' } },
  { id: 'sales', label: 'Sales operations', blurb: 'Send each lead to the right person fast, and make sure someone calls.',
    ids: ['routing_rules', 'rotation', 'returning_buyer', 'assignment_alerts', 'follow_ups', 'speed_to_lead', 'roles', 'teams', 'mobile_app'], page: { href: '/sales-operations', label: 'Sales operations' } },
  { id: 'inventory', label: 'Projects and inventory', blurb: 'Every project, tower, floor and unit with live availability and one price source.',
    ids: ['projects', 'hierarchy', 'units', 'inventory_status', 'inventory_history', 'inventory_import', 'inventory_views', 'unit_blocking', 'bookings', 'inventory_absorption', 'price_permissions', 'microsites'], page: { href: '/inventory-management', label: 'Inventory management' } },
  { id: 'visits', label: 'Site visits', blurb: 'From a scheduled visit to a booked unit.', ids: ['site_visits'], page: { href: '/site-visits-and-bookings', label: 'Site visits and bookings' } },
  { id: 'partners', label: 'Channel partners', blurb: 'Share projects, register buyers and settle conflicts on a record.',
    ids: ['partner_network', 'project_sharing', 'buyer_registration', 'registration_review', 'agency_ownership', 'commissions'], page: { href: '/channel-partner-management', label: 'Channel partner management' } },
  { id: 'analytics', label: 'Analytics', blurb: 'Where leads come from, how fast they are called, and what sells.', ids: ['funnel', 'channel_performance', 'sales_velocity'], page: { href: '/sales-analytics', label: 'Sales analytics' } },
  { id: 'platform', label: 'Platform and security', blurb: 'Isolation between customers, audit trails and automation.', ids: ['tenant_isolation', 'audit_log', 'support_access', 'online_payments', 'automation'] },
]
