// lib/import/lead-row.ts — the one shape of an imported lead, shared by the import screen (lib/import/smart.ts) and
// POST /api/leads/import, so what the screen calls valid is exactly what the server accepts.
import { z } from 'zod'

/** Who may import leads and use the import helpers (POST /api/leads/import checks the same roles). */
export const IMPORT_ROLES = ['owner', 'admin', 'manager'] as const

export const LEAD_SOURCES = ['website', 'meta_ads', 'google_ads', '99acres', 'housing', 'magicbricks', 'whatsapp', 'referral', 'walk_in', 'csv_import', 'other'] as const
export const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'site_visit_scheduled', 'site_visited', 'negotiation', 'booked', 'lost', 'junk'] as const

const shortList = z.array(z.string().trim().min(1).max(60)).max(10)

export const ImportLeadSchema = z.object({
  name: z.string().trim().min(2, 'Name needs at least 2 letters').max(100, 'Name is longer than 100 characters'),
  phone: z.string().min(7, 'Phone needs at least 7 digits').max(20, 'Phone is too long'),
  email: z.string().email('Not a valid e-mail address').optional().nullable().or(z.literal('')),
  source: z.enum(LEAD_SOURCES).default('csv_import'),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  budget_min: z.coerce.number().min(0).optional().nullable(),
  budget_max: z.coerce.number().min(0).optional().nullable(),
  notes: z.string().max(2000, 'Notes are longer than 2,000 characters').optional().nullable(),
  created_at: z.string().datetime().optional().nullable(),
  status: z.enum(LEAD_STATUSES).default('new'),
  owner: z.string().max(200).optional().nullable(),
  project_name: z.string().max(200).optional().nullable(),
  campaign_name: z.string().max(200).optional().nullable(),
  req_configurations: shortList.optional().nullable(),
  req_locations: shortList.optional().nullable(),
})

export type ImportLead = z.infer<typeof ImportLeadSchema>
