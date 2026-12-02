// lib/settings/visibility.ts — modules a workspace's owners and admins choose to hide from their team (#53,
// docs/product/MODULE_VISIBILITY_RECOMMENDATION.md, option A). Stored in org_settings.modules (20260119).
//
// This is a preference about what the app SHOWS. It is kept apart from everything that protects or bills:
//   • Plan entitlements (lib/auth/entitlements.ts, set by RE staff) always win: a module the plan doesn't include
//     is off whatever this says, and it can't be "shown" from here.
//   • Permissions (lib/auth/permissions.ts) and every server check stay exactly as they are; APIs, automations,
//     routing, webhooks and cron jobs keep running for hidden modules, so leads keep flowing and showing a module
//     again restores everything as it was.
//   • A module another shown module relies on can't be hidden (DEPENDS_ON), so nothing visible links into a gap.
// Pure and dependency-free: used by the settings route, the layout and the client settings form alike.

export const HIDEABLE = [
  'projects', 'inventory', 'sales', 'visits', 'partners', 'documents',
  'campaigns', 'whatsapp', 'routing', 'integrations', 'analytics', 'performance',
] as const
export type HideableModule = (typeof HIDEABLE)[number]

export const MODULE_INFO: Record<HideableModule, { label: string; hides: string }> = {
  projects: { label: 'Projects', hides: 'The Projects pages and plot maps.' },
  inventory: { label: 'Inventory', hides: 'Inventory and listings pages.' },
  sales: { label: 'Sales pipeline', hides: 'Sales & partners: deals, blockings and bookings.' },
  visits: { label: 'Site visits', hides: 'The Site visits page.' },
  partners: { label: 'Channel partners', hides: 'The Partner network page.' },
  documents: { label: 'Document templates', hides: 'Document templates.' },
  campaigns: { label: 'Campaigns', hides: 'WhatsApp and e-mail campaigns.' },
  whatsapp: { label: 'WhatsApp inbox', hides: 'The shared WhatsApp inbox. Auto-replies keep working.' },
  routing: { label: 'Lead routing', hides: 'The Lead routing page. Leads are still assigned by your rules.' },
  integrations: { label: 'Integrations', hides: 'The Integrations page. Connected sources keep sending leads.' },
  analytics: { label: 'Analytics & reports', hides: 'Analytics and reports.' },
  performance: { label: 'Performance & rewards', hides: 'Performance, leaderboards and rewards.' },
}

/** A shown module needs these to be shown too (it links into them and its work happens there). */
export const DEPENDS_ON: Partial<Record<HideableModule, readonly HideableModule[]>> = {
  inventory: ['projects'],
  sales: ['inventory'],
  partners: ['sales'],
}

export interface ModuleVisibility { hidden: HideableModule[] }
export const DEFAULT_VISIBILITY: ModuleVisibility = { hidden: [] }

const isHideable = (v: unknown): v is HideableModule => typeof v === 'string' && (HIDEABLE as readonly string[]).includes(v)

/** Known keys only, no repeats, in a fixed order. Never throws. */
export function normaliseVisibility(input: unknown): ModuleVisibility {
  const o = input && typeof input === 'object' && !Array.isArray(input) ? (input as { hidden?: unknown }) : {}
  const asked = new Set((Array.isArray(o.hidden) ? o.hidden : []).filter(isHideable))
  return { hidden: HIDEABLE.filter((k) => asked.has(k)) }
}

/** Modules that use `key` (so it can't be hidden while they are shown). */
export function dependentsOf(key: HideableModule): HideableModule[] {
  return HIDEABLE.filter((m) => (DEPENDS_ON[m] ?? []).includes(key))
}

/**
 * Why this choice can't be saved, or null. `plan` is the plan's module map: a module the plan already switches off
 * doesn't count as "shown", so it never blocks hiding what it depends on.
 */
export function visibilityProblem(vis: ModuleVisibility, plan: Partial<Record<string, boolean>>): string | null {
  const hidden = new Set(vis.hidden)
  for (const m of HIDEABLE) {
    if (hidden.has(m) || plan[m] === false) continue
    for (const need of DEPENDS_ON[m] ?? []) {
      if (hidden.has(need) && plan[need] !== false) {
        return `${MODULE_INFO[m].label} uses ${MODULE_INFO[need].label}. Hide ${MODULE_INFO[m].label} too, or keep ${MODULE_INFO[need].label} shown.`
      }
    }
  }
  return null
}

/** Hidden by the workspace (on in the plan, switched off here). Plan-off modules are not listed: the plan says why. */
export function hiddenByWorkspace(vis: ModuleVisibility, plan: Partial<Record<string, boolean>>): HideableModule[] {
  return vis.hidden.filter((m) => plan[m] !== false)
}
