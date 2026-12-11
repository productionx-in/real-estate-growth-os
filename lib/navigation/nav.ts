// lib/navigation/nav.ts
// One definition of the workspace navigation, shared by the sidebar, the phone tab bar and the ⌘K palette,
// so the three can never disagree about what a role sees. This only decides which links are shown; every
// page and API still authorises on the server.
import type { MemberRole } from '@/types/database'
import { canCreateLeads } from '@/lib/auth/permissions'

export type NavKey =
  | 'home' | 'today' | 'leads' | 'visits' | 'inbox' | 'sales' | 'routing' | 'speed' | 'projects' | 'inventory'
  | 'documents' | 'analytics' | 'integrations' | 'team' | 'settings' | 'billing' | 'audit' | 'support' | 'partners' | 'help' | 'listings' | 'campaigns' | 'performance' | 'calendar' | 'teams' | 'rewards' | 'calculators' | 'attendance'

export interface NavLink {
  key: NavKey
  label: string
  href: string
  /** Only the exact path counts as "here" (the workspace home). */
  exact?: boolean
  /** Other sections this link stands for (Projects & Inventory is also "here" on /inventory). */
  also?: string[]
}

export interface NavGroup {
  /** Omitted for the first group: the everyday pages need no heading. */
  title?: string
  items: NavLink[]
  /** Folded away until opened (the sidebar remembers the choice; it opens itself when you are on one of its pages). */
  collapsible?: boolean
  /** Pinned to the foot of the sidebar (Settings, Help). */
  bottom?: boolean
}

export type OrgType = 'developer' | 'channel_partner'

/** Path segment after the workspace slug → the module that must be on for the link to show (lib/auth/entitlements.ts). */
export const MODULE_OF_SEGMENT: Record<string, string> = {
  projects: 'projects', sales: 'sales', visits: 'visits', documents: 'documents', partners: 'partners', inventory: 'inventory', listings: 'inventory',
  campaigns: 'campaigns', inbox: 'whatsapp', routing: 'routing', integrations: 'integrations', analytics: 'analytics',
  performance: 'performance', rewards: 'performance',
  // Not a paid module: the layout lists it as off while team structure is switched off (Settings → Sales structure).
  teams: 'teams',
  attendance: 'projects',
}

export { ROLE_LABELS } from '@/lib/auth/permissions'

const isAdmin = (role: MemberRole) => role === 'owner' || role === 'admin'

export function navGroups(orgSlug: string, role: MemberRole = 'sales_exec', orgType: OrgType = 'developer', disabledModules: string[] = []): NavGroup[] {
  const at = (path: string) => `/${orgSlug}${path}`
  const L = (key: NavKey, label: string, path: string, exact = false): NavLink => ({ key, label, href: at(path), ...(exact ? { exact } : {}) })
  const home = L('home', 'Home', '', true)
  const today = L('today', 'Today', '/today')
  const visits = L('visits', 'Site visits', '/visits')
  // Each person's follow-ups and site visits by day, week or month; managers also see the team's (lib/calendar/rules.ts).
  const calendar = L('calendar', 'Calendar', '/calendar')
  const inbox = L('inbox', 'WhatsApp inbox', '/inbox')
  const projects = L('projects', 'Projects', '/projects')
  const inventory = L('inventory', 'Inventory', '/inventory')
  const documents = L('documents', 'Document templates', '/documents')
  const team = L('team', 'Team', '/team')
  // Teams (20260097): leaders, members, projects and team comparison, for the people who run or lead teams.
  const teams = L('teams', 'Teams', '/teams')
  // Rewards (20260100): programmes to win and rewards won, for everyone who sells; managers run them.
  const rewards = L('rewards', 'Rewards', '/rewards')
  // Points, targets, missions, achievements and the team leaderboard (lib/performance/*), for everyone who sells.
  const performance = L('performance', 'Performance', '/performance')
  // Agencies: resale and rental listings from owners (everyone in the agency; owner details are filtered by role).
  const listings = L('listings', 'Listings', '/listings')
  // Marketing campaigns to lead segments: owners, admins and managers (the pages and API check again).
  const campaigns = L('campaigns', 'Campaigns', '/campaigns')
  // Loan, cost-sheet, affordability and area calculators with the workspace's defaults (Settings → Calculators).
  const calculators = L('calculators', 'Calculators', '/calculators')
  // Site attendance (20260150): check in at the project, approvals for managers, payroll export for admins.
  const attendance = L('attendance', 'Site attendance', '/attendance')
  const agency = orgType === 'channel_partner'

  // The slim rail (revision brief P1.5): seven places for people who run the business, four for people who sell,
  // everything else one tap away under "More". Team, Integrations, Plan & billing, Audit log and Support access live
  // in the searchable Settings hub instead of the rail. Pages and APIs still authorise on the server.
  const projectsInventory: NavLink = disabledModules.includes('projects')
    ? inventory
    : { ...projects, label: 'Projects & Inventory', also: [at('/inventory')] }
  const reports = L('analytics', 'Reports', '/analytics')
  const partnersHub = L('partners', 'Partners', '/partners')
  const salesBookings = L('sales', 'Sales & bookings', '/sales')
  const routing = L('routing', 'Lead routing', '/routing')
  const speed = L('speed', 'Speed to lead', '/speed-to-lead')
  const settings = L('settings', 'Settings', '/settings')
  const help = L('help', 'Help & support', '/help')
  const more = (items: NavLink[]): NavGroup => ({ title: 'More', collapsible: true, items })
  const foot = (items: NavLink[]): NavGroup => ({ bottom: true, items })

  let groups: NavGroup[]
  if (role === 'readonly') {
    groups = [{ items: [home, ...(agency ? [listings] : []), projectsInventory, documents, reports] }, foot([help])]
  } else if (role === 'sales_exec' || role === 'team_lead') {
    // Frontline: the calling desk, their leads, what's available, and today's visits.
    groups = [
      { items: [home, today, L('leads', role === 'team_lead' ? 'Team leads' : 'My leads', '/leads'), inventory, visits] },
      more([calendar, inbox, L('sales', 'Sales', '/sales'), ...(agency ? [listings] : []), ...(agency ? [] : [attendance]), calculators, performance, ...(role === 'team_lead' ? [teams] : [])]),
      foot([help]),
    ]
  } else if (role === 'post_sales') {
    groups = [
      { items: [home, L('leads', 'Booked customers', '/leads'), calendar, inbox] },
      { title: 'Customers', items: [L('sales', 'Bookings', '/sales'), documents, projects, inventory] },
      foot([help]),
    ]
  } else if (orgType === 'channel_partner') {
    groups = [
      { items: [home, today, L('leads', 'Referred leads', '/leads'), listings, visits, partnersHub, reports] },
      more([calendar, inbox, L('sales', 'Deals & commissions', '/sales'), campaigns, calculators, performance, rewards, teams, ...(isAdmin(role) ? [] : [team])]),
      foot([...(isAdmin(role) ? [settings] : []), help]),
    ]
  } else {
    // Owners, admins and managers of a developer.
    groups = [
      { items: [home, today, L('leads', 'Leads', '/leads'), projectsInventory, visits, partnersHub, reports] },
      more([calendar, inbox, salesBookings, campaigns, routing, speed, documents, attendance, calculators, performance, rewards, teams, ...(isAdmin(role) ? [] : [team])]),
      foot([...(isAdmin(role) ? [settings] : []), help]),
    ]
  }

  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => {
        const mod = MODULE_OF_SEGMENT[i.href.split('/')[2] ?? '']
        return !mod || !disabledModules.includes(mod)
      }),
    }))
    .filter((g) => g.items.length > 0)
}

/** Is this link the page being viewed? The longest matching link wins, so /leads/new lights up Leads only. */
export function isActiveLink(link: NavLink, pathname: string): boolean {
  if (link.exact) return pathname === link.href
  return [link.href, ...(link.also ?? [])].some((h) => pathname === h || pathname.startsWith(`${h}/`))
}

/** Phone tab bar: at most four destinations (plus "More", which opens the full menu), in this order of use.
 *  People who sell get Today, Leads, Inventory and Visits (with a + Lead button); everyone else starts from Home. */
const TAB_PRIORITY: NavKey[] = ['home', 'today', 'leads', 'inbox', 'visits', 'projects', 'inventory', 'analytics']
const FRONTLINE_TABS: NavKey[] = ['today', 'leads', 'inventory', 'visits']

export function tabLinks(groups: NavGroup[], role?: MemberRole): NavLink[] {
  const all = groups.flatMap((g) => g.items)
  const order = role && isFrontline(role) ? [...FRONTLINE_TABS, ...TAB_PRIORITY] : TAB_PRIORITY
  const seen = new Set<NavKey>()
  return order.map((k) => all.find((i) => i.key === k)).filter((i): i is NavLink => !!i && !seen.has(i.key) && !!seen.add(i.key)).slice(0, 4)
}

/** Short labels for the tab bar (the full label is the accessible name). */
export const TAB_LABELS: Partial<Record<NavKey, string>> = { leads: 'Leads', inbox: 'Inbox', visits: 'Visits' }

/** People who sell (calling desk first, + Lead in the phone bar). */
export const isFrontline = (role: MemberRole) => role === 'sales_exec' || role === 'team_lead'

/** Who may add a lead by hand (mirrors the check on /leads/new and POST /api/leads). */
export const canCreateLead = (role: MemberRole) => canCreateLeads(role)
