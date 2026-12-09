// lib/platform/labels.ts — plain-language wording for the console: staff-activity actions, record types and plurals.
// Raw codes ("plot_map.request_sent", "org_subscription") never reach the screen.

const SENTENCE: Record<string, string> = {
  'demo.enabled': 'Turned demo access on', 'demo.disabled': 'Turned demo access off', 'demo.reset': 'Reset the demo workspace',
  'plot_map.request_sent': 'Sent a plot map request', 'plot_map.request_changes': 'Asked for plot map changes', 'plot_map.request_cancelled': 'Cancelled a plot map request',
  'pricing.discount_created': 'Created a discount', 'pricing.discount_updated': 'Updated a discount', 'pricing.plan_created': 'Created a plan', 'pricing.plan_updated': 'Updated a plan',
  'pricing.prices_saved': 'Saved prices', 'pricing.settings_saved': 'Saved pricing settings',
  'project.import_requested': 'Requested a project import', 'project.import_request_changes': 'Asked for import changes', 'project.import_request_cancelled': 'Cancelled an import request',
  'research.access_granted': 'Granted research access', 'research.access_revoked': 'Removed research access', 'research.clients_exported': 'Exported client data', 'research.leads_exported': 'Exported research leads',
  'sales.activity_logged': 'Logged a sales activity', 'sales.prospect_created': 'Added a prospect', 'sales.prospect_updated': 'Updated a prospect', 'sales.website_requests_imported': 'Imported website requests',
  'site_content.draft_discarded': 'Discarded a website draft', 'site_content.draft_saved': 'Saved a website draft', 'site_content.published': 'Published website content', 'site_content.rolled_back': 'Rolled back website content', 'site_content.section_toggled': 'Showed or hid a website section',
  'staff.added': 'Added a staff member', 'staff.deactivated': 'Deactivated a staff member', 'staff.reactivated': 'Reactivated a staff member', 'staff.removed': 'Removed a staff member', 'staff.role_changed': 'Changed a staff role', 'staff.setup_link_reissued': 'Sent a new staff setup link',
  'support.case_opened': 'Opened a support case', 'support.case_note_added': 'Added a support note', 'support.case_replied': 'Replied to a support case', 'support.case_updated': 'Updated a support case',
}
const NOUN: Record<string, string> = { org: 'workspace', plot_map: 'plot map', site_content: 'website content', sales: 'sales', support: 'support', staff: 'staff', pricing: 'pricing', research: 'research', project: 'project', demo: 'demo' }

const sentence = (s: string) => s.replace(/^\w/, (c) => c.toUpperCase())

/** "plot_map.request_sent" → "Sent a plot map request". Unknown codes fall back to "Workspace: lifecycle changed". */
export function describeAction(action: string): string {
  if (SENTENCE[action]) return SENTENCE[action]
  const [domain, ...rest] = action.split('.')
  const what = rest.join(' ').replace(/_/g, ' ').trim()
  const noun = NOUN[domain] ?? domain.replace(/_/g, ' ')
  return what ? `${sentence(noun)}: ${what}` : sentence(noun)
}

const TARGET: Record<string, string> = {
  org: 'Workspace', organisation: 'Workspace', organisations: 'Workspace', org_subscription: 'Subscription', subscription: 'Subscription', prospect: 'Prospect', support_case: 'Support case',
  staff: 'Staff member', platform_staff: 'Staff member', plot_layout: 'Plot map', plot_map: 'Plot map', project: 'Project', site_content: 'Website content', pricing_plan: 'Plan', discount: 'Discount', research: 'Research', demo: 'Demo', integration: 'Integration', invoice: 'Invoice', payment: 'Payment',
}
export function describeTarget(type: string): string {
  return TARGET[type] ?? sentence(type.replace(/[._]/g, ' '))
}

/** "1 agency", "2 agencies". */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
