// lib/research/schema.ts — Console → Research & client data: the filters, sort orders, labels and CSV columns.
// Pure (no database). Research rows come from the research_leads view (migration 20260128), which only ever holds
// anonymised attributes from workspaces with consent on both sides; nothing here can add a personal-data column.
import { z } from 'zod'

export const LEAD_SOURCES = {
  meta_ads: 'Meta Ads', google_ads: 'Google Ads', '99acres': '99acres', magicbricks: 'MagicBricks', housing: 'Housing',
  website: 'Website', referral: 'Channel Partner / referral', walk_in: 'Walk-In', whatsapp: 'WhatsApp', csv_import: 'Imported', other: 'Other',
} as const
export const PROPERTY_TYPES = { plot: 'Plot', villa: 'Villa', flat: 'Flat', commercial: 'Commercial', mixed_use: 'Mixed use', not_given: 'Not given' } as const
export const BUDGET_BANDS = { under_50l: 'Under ₹50 L', '50l_1cr': '₹50 L – 1 Cr', '1cr_2cr': '₹1 – 2 Cr', '2cr_5cr': '₹2 – 5 Cr', '5cr_plus': '₹5 Cr +', not_given: 'Not given' } as const
export const AREA_BANDS = { under_200: 'Under 200', '200_500': '200 – 500', '500_1000': '500 – 1,000', '1000_2000': '1,000 – 2,000', '2000_plus': '2,000 +', not_given: 'Not given' } as const
export const STAGES = {
  new: 'New', contacted: 'Contacted', qualified: 'Qualified', site_visit_scheduled: 'Visit scheduled', site_visited: 'Visited',
  negotiation: 'Negotiation', booked: 'Booked', lost: 'Lost', junk: 'Junk',
} as const
export const RESPONSE_BANDS = {
  under_5m: 'Under 5 min', '5_15m': '5 – 15 min', '15_60m': '15 – 60 min', '1_4h': '1 – 4 h', '4_24h': '4 – 24 h', over_24h: 'Over 24 h', no_response: 'No response yet',
} as const
export const SITE_VISITS = { visited: 'Visited', scheduled: 'Scheduled', no_show: 'No-show', cancelled: 'Cancelled', none: 'No visit' } as const
export const CLIENT_TYPES = { developer: 'Developer', agency: 'Agency' } as const

const keysOf = <T extends Record<string, string>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]]
const list = <T extends Record<string, string>>(o: T) =>
  z.preprocess((v) => (v === undefined || v === '' ? [] : Array.isArray(v) ? v : String(v).split(',')), z.array(z.enum(keysOf(o))).max(20))
const day = z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional())
const text = (max: number) => z.preprocess((v) => (typeof v === 'string' ? v.trim() || undefined : undefined), z.string().max(max).optional())

export const LEAD_SORTS = ['created_on', 'client_name', 'lead_source', 'property_type', 'budget_band', 'corridor', 'city', 'stage', 'response_rank', 'site_visit'] as const
export const CLIENT_SORTS = ['name', 'client_type', 'city', 'plan', 'active_projects', 'onboarded_at'] as const

export const LeadFilters = z.object({
  clientType: list(CLIENT_TYPES),
  org: z.preprocess((v) => (v === '' ? undefined : v), z.string().uuid().optional()),
  source: list(LEAD_SOURCES),
  propertyType: list(PROPERTY_TYPES),
  configuration: text(40),
  areaBand: list(AREA_BANDS),
  budgetBand: list(BUDGET_BANDS),
  facing: text(40),
  corridor: text(80),
  stage: list(STAGES),
  response: list(RESPONSE_BANDS),
  siteVisit: list(SITE_VISITS),
  from: day,
  to: day,
  sort: z.enum(LEAD_SORTS).catch('created_on'),
  dir: z.enum(['asc', 'desc']).catch('desc'),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
}).refine((f) => !f.from || !f.to || f.from <= f.to, { message: 'The start date is after the end date.', path: ['to'] })
export type LeadFiltersT = z.infer<typeof LeadFilters>

export const ClientFilters = z.object({
  clientType: list(CLIENT_TYPES),
  q: text(80),
  research: z.enum(['any', 'active', 'pending', 'off']).catch('any'),
  sort: z.enum(CLIENT_SORTS).catch('name'),
  dir: z.enum(['asc', 'desc']).catch('asc'),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
})
export type ClientFiltersT = z.infer<typeof ClientFilters>

/** URLSearchParams / Next searchParams → a plain object (repeated keys become arrays). */
export function paramsObject(sp: URLSearchParams | Record<string, string | string[] | undefined>): Record<string, unknown> {
  if (sp instanceof URLSearchParams) {
    const out: Record<string, unknown> = {}
    for (const k of new Set(sp.keys())) { const all = sp.getAll(k); out[k] = all.length > 1 ? all : all[0] }
    return out
  }
  return { ...sp }
}

/** Exactly the columns a research row has. The research_leads view has no others; this list is what is selected. */
export const RESEARCH_COLUMNS = ['research_id', 'client_name', 'client_type', 'lead_source', 'property_type', 'configuration', 'area_band',
  'budget_band', 'facing', 'corridor', 'city', 'stage', 'response_band', 'site_visit', 'created_on'] as const
/** Never selected, exported or shown in research, whatever the view may hold in future. */
export const PERSONAL_DATA = /^(name|email|phone|phone_e164|notes|address|custom_fields|field_values|source_metadata|lead_id|id|assigned_to|external_lead_id|ad_|form_|campaign_)/

export const PAGE_SIZE = 50
export const EXPORT_MAX = 50_000

export type ResearchRow = Record<(typeof RESEARCH_COLUMNS)[number], string>
const label = (map: Record<string, string>, v: string) => map[v] ?? v

/** One research row as the CSV shows it: readable labels, no keys. */
export function researchCsvRow(r: ResearchRow): Record<string, string> {
  return {
    'Research ID': r.research_id, Client: r.client_name, 'Client type': label(CLIENT_TYPES, r.client_type),
    'Lead source': label(LEAD_SOURCES, r.lead_source), 'Property type': label(PROPERTY_TYPES, r.property_type),
    'BHK / configuration': r.configuration, 'Area band (workspace unit)': label(AREA_BANDS, r.area_band),
    'Budget band': label(BUDGET_BANDS, r.budget_band), Facing: r.facing, Corridor: r.corridor, City: r.city,
    'Pipeline stage': label(STAGES, r.stage), 'First response': label(RESPONSE_BANDS, r.response_band),
    'Site visit': label(SITE_VISITS, r.site_visit), 'Created on': r.created_on,
  }
}

export type ClientRow = {
  org_id: string; name: string; client_type: string; plan: string; lifecycle_state: string; onboarded_at: string; city: string | null
  active_projects: number; owner_name: string | null; owner_email: string | null; owner_phone: string | null
  research_opt_in: boolean; research_agreement_ref: string | null; research_active: boolean
}
export function researchStatus(c: Pick<ClientRow, 'research_opt_in' | 'research_agreement_ref'>): { key: 'active' | 'owner_only' | 'agreement_only' | 'off'; label: string } {
  if (c.research_opt_in && c.research_agreement_ref) return { key: 'active', label: 'Sharing research data' }
  if (c.research_opt_in) return { key: 'owner_only', label: 'Owner agreed — agreement not recorded' }
  if (c.research_agreement_ref) return { key: 'agreement_only', label: 'Agreement recorded — owner has not switched it on' }
  return { key: 'off', label: 'Not sharing' }
}
export function clientCsvRow(c: ClientRow): Record<string, string | number> {
  return {
    Company: c.name, Type: label(CLIENT_TYPES, c.client_type), City: c.city ?? '', Plan: c.plan, 'Active projects': c.active_projects,
    'Onboarded on': c.onboarded_at.slice(0, 10), 'Owner name': c.owner_name ?? '', 'Owner e-mail': c.owner_email ?? '', 'Owner phone': c.owner_phone ?? '',
    'Workspace state': c.lifecycle_state, 'Research data': researchStatus(c).label, 'Research agreement': c.research_agreement_ref ?? '',
  }
}

/** A short description of the active filters, for the audit log (never row contents). */
export function filterSummary(f: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(f).filter(([k, v]) => !['page'].includes(k) && v !== undefined && !(Array.isArray(v) && !v.length)))
}
