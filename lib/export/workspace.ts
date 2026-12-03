// lib/export/workspace.ts — what goes into the owner's full workspace backup (Settings → Data export) and how a
// table becomes CSV and JSON. The list is an explicit allowlist of the workspace's own business records; anything
// holding credentials (integration connections, API keys, webhook secrets, calendar feed tokens, invitations,
// share links) is left out, and any column whose name looks like a secret is dropped as a second guard.
import Papa from 'papaparse'
import { CSV_FORMULA } from '@/lib/utils/csv'

export interface ExportTable { table: string; file: string; label: string; via?: 'lead' }

export const EXPORT_TABLES: readonly ExportTable[] = [
  { table: 'leads_all', file: 'leads', label: 'Leads (including archived)' },
  { table: 'lead_activities', file: 'lead_activities', label: 'Lead timeline', via: 'lead' },
  { table: 'lead_tasks', file: 'lead_tasks', label: 'Follow-ups and tasks' },
  { table: 'lead_touchpoints', file: 'lead_touchpoints', label: 'Lead touchpoints' },
  { table: 'lead_documents', file: 'lead_documents', label: 'Lead documents (details, not files)' },
  { table: 'lead_unit_links', file: 'lead_unit_links', label: 'Units linked to leads' },
  { table: 'lead_partner_attributions', file: 'lead_partner_attributions', label: 'Channel-partner credits' },
  { table: 'partner_registration_receipts', file: 'partner_registration_receipts', label: 'Partner registration receipts' },
  { table: 'lead_segments', file: 'lead_segments', label: 'Segments' },
  { table: 'lead_segment_members', file: 'lead_segment_members', label: 'Segment members' },
  { table: 'projects', file: 'projects', label: 'Projects' },
  { table: 'project_hierarchy_nodes', file: 'project_hierarchy', label: 'Towers, phases and floors' },
  { table: 'inventory_items', file: 'inventory', label: 'Inventory' },
  { table: 'inventory_status_history', file: 'inventory_status_history', label: 'Inventory status history' },
  { table: 'unit_holds', file: 'unit_holds', label: 'Holds' },
  { table: 'inventory_blockings', file: 'blockings', label: 'Blockings' },
  { table: 'bookings', file: 'bookings', label: 'Bookings' },
  { table: 'booking_milestones', file: 'booking_milestones', label: 'Payment milestones' },
  { table: 'deals', file: 'deals', label: 'Deals' },
  { table: 'deal_credit_splits', file: 'deal_credit_splits', label: 'Shared deal credit' },
  { table: 'site_visits', file: 'site_visits', label: 'Site visits' },
  { table: 'channel_partners', file: 'channel_partners', label: 'Channel partners' },
  { table: 'channel_partner_commissions', file: 'channel_partner_commissions', label: 'Partner commissions' },
  { table: 'listings', file: 'listings', label: 'Listings' },
  { table: 'campaigns', file: 'campaigns', label: 'Campaigns' },
  { table: 'campaign_recipients', file: 'campaign_recipients', label: 'Campaign recipients' },
  { table: 'whatsapp_conversations', file: 'whatsapp_conversations', label: 'WhatsApp conversations' },
  { table: 'whatsapp_messages', file: 'whatsapp_messages', label: 'WhatsApp messages' },
  { table: 'document_templates', file: 'document_templates', label: 'Document templates' },
  { table: 'routing_rules', file: 'routing_rules', label: 'Routing rules' },
  { table: 'teams', file: 'teams', label: 'Teams' },
  { table: 'team_members', file: 'team_members', label: 'Team members' },
  { table: 'performance_targets', file: 'targets', label: 'Targets' },
  { table: 'org_business_profiles', file: 'business_profile', label: 'Business profile' },
  { table: 'org_subscription_invoices', file: 'invoices', label: 'RE invoices' },
  { table: 'org_audit_logs', file: 'audit_log', label: 'Audit log' },
]

/** Never exported, even if a listed table gains such a column later. */
export const SECRET_COLUMN = /(token|secret|password|passcode|api_?key|hash|otp|credential|private_key)/i

export function stripSecrets(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !SECRET_COLUMN.test(k))))
}

/** CSV for a spreadsheet: nested values as JSON text; formula-like cells escaped. */
export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return ''
  const cols = Array.from(rows.reduce((set, r) => { Object.keys(r).forEach((k) => set.add(k)); return set }, new Set<string>()))
  const flat = rows.map((r) => Object.fromEntries(cols.map((c) => {
    const v = r[c]
    return [c, v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : v]
  })))
  return Papa.unparse({ fields: cols, data: flat }, { escapeFormulae: CSV_FORMULA })
}

export const MAX_ROWS_PER_TABLE = 200_000

export function readme(meta: { org: string; generatedAt: string; counts: { file: string; label: string; rows: number | null; capped?: boolean }[] }) {
  return [
    `Workspace backup — ${meta.org}`,
    `Generated: ${meta.generatedAt} (IST)`,
    '',
    'Each record type is included twice: as CSV (open in Excel or Google Sheets) and as JSON (exact values, for re-import).',
    'Left out on purpose: passwords, API keys, integration and webhook credentials, calendar feed links, invitation links',
    'and buyer share links. Uploaded files (photos, PDFs) are not included; their details are.',
    '',
    'Contents:',
    ...meta.counts.map((c) => `  ${c.file}.csv / .json — ${c.label}: ${c.rows === null ? 'not available' : `${c.rows.toLocaleString('en-IN')} rows${c.capped ? ` (first ${MAX_ROWS_PER_TABLE.toLocaleString('en-IN')})` : ''}`}`),
    '',
  ].join('\n')
}
