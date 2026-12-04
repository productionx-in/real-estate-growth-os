// lib/import/project-draft.ts — the one shape of a project + inventory draft read from a brochure, layout image or
// sheet (docs/product/PROJECT_IMPORT.md). Shared by the extractor (AI or local), the review screen and the commit
// route, so what the screen calls ready is exactly what the server accepts. Pure: no I/O.
import { z } from 'zod'
import { parseAmount } from '@/lib/import/smart'
import type { ProjectCategory, ProjectType, InventoryStatus } from '@/types/database'

export { PROJECT_IMPORT_ROLES, canImportProjects } from '@/lib/import/project-roles'

export const PROJECT_KINDS = ['plotted', 'villa', 'apartment', 'commercial', 'mixed'] as const
export type ProjectKind = typeof PROJECT_KINDS[number]
export const KIND_LABEL: Record<ProjectKind, string> = { plotted: 'Plotted', villa: 'Villa', apartment: 'Apartment', commercial: 'Commercial', mixed: 'Mixed use' }
export const KIND_TO_DB: Record<ProjectKind, { category: ProjectCategory; type: ProjectType }> = {
  plotted: { category: 'plotted_developments', type: 'plots' },
  villa: { category: 'villas_gated_communities', type: 'residential' },
  apartment: { category: 'apartments', type: 'residential' },
  commercial: { category: 'commercial_sale', type: 'commercial' },
  mixed: { category: 'mixed_use', type: 'mixed_use' },
}
export const CATEGORY_TO_KIND: Record<ProjectCategory, ProjectKind> = {
  plotted_developments: 'plotted', villas_gated_communities: 'villa', apartments: 'apartment', commercial_sale: 'commercial', mixed_use: 'mixed',
}

export const FACINGS = ['East', 'West', 'North', 'South', 'North-East', 'North-West', 'South-East', 'South-West'] as const
export type Facing = typeof FACINGS[number]
export const AREA_UNITS = ['sqyd', 'sqft'] as const
export type AreaUnit = typeof AREA_UNITS[number]
export const AREA_LABEL: Record<AreaUnit, string> = { sqyd: 'Sq.Yd', sqft: 'Sq.Ft' }
export const UNIT_STATUSES = ['available', 'on_hold', 'booked', 'sold', 'blocked'] as const satisfies readonly InventoryStatus[]
export const AUTHORITIES = ['RERA', 'HMDA', 'DTCP', 'Other'] as const
export const CONFIDENCE = ['high', 'medium', 'low'] as const
export type Confidence = typeof CONFIDENCE[number]

const text = (max: number) => z.string().trim().max(max).nullable()
const amount = z.number().finite().min(0).max(1e11).nullable()

export const DraftProjectSchema = z.object({
  name: text(200),
  kind: z.enum(PROJECT_KINDS).nullable(),
  location: text(300),
  city: text(120),
  approvalNumber: text(120),
  approvalAuthority: z.enum(AUTHORITIES).nullable(),
  baseRate: amount,
  baseRateUnit: z.enum(AREA_UNITS).nullable(),
  pricingRules: z.array(z.string().trim().min(1).max(200)).max(20),
  highlights: z.array(z.string().trim().min(1).max(200)).max(10),
  /** Fields the reader was unsure of (shown in amber). */
  unsure: z.array(z.enum(['name', 'kind', 'location', 'approvalNumber', 'baseRate'])).max(5),
})
export type DraftProject = z.infer<typeof DraftProjectSchema>

export const DraftUnitSchema = z.object({
  code: z.string().trim().max(60),
  phase: text(60),
  tower: text(60),
  floor: z.number().int().min(-5).max(300).nullable(),
  bhk: text(30),
  area: z.number().finite().min(0).max(1e7).nullable(),
  areaUnit: z.enum(AREA_UNITS).nullable(),
  dimensions: text(60),
  facing: z.enum(FACINGS).nullable(),
  corner: z.boolean(),
  price: amount,
  status: z.enum(UNIT_STATUSES),
  /** The reader could not read this row clearly (blurry plot number, guessed area…). */
  unsure: z.boolean(),
})
export type DraftUnit = z.infer<typeof DraftUnitSchema>

export const DraftSchema = z.object({
  project: DraftProjectSchema,
  units: z.array(DraftUnitSchema).max(5000),
  /** How the draft was read: by an AI model, by the local PDF reader, or from a sheet. */
  source: z.enum(['ai', 'local', 'sheet']),
  /** A layout picture: plot numbers were read, but map shapes are drawn separately in /map. */
  layoutImage: z.boolean(),
  notes: z.array(z.string().max(300)).max(20),
})
export type Draft = z.infer<typeof DraftSchema>

export const emptyProject = (): DraftProject => ({
  name: null, kind: null, location: null, city: null, approvalNumber: null, approvalAuthority: null,
  baseRate: null, baseRateUnit: null, pricingRules: [], highlights: [], unsure: [],
})
export const emptyUnit = (): DraftUnit => ({
  code: '', phase: null, tower: null, floor: null, bhk: null, area: null, areaUnit: null, dimensions: null,
  facing: null, corner: false, price: null, status: 'available', unsure: false,
})

// ── Normalising what a document says ───────────────────────────────────────────────────────────────────────────

/** Built-in abbreviations; a workspace's learned ones (project_import_aliases) are added on top. */
export const FACING_ALIASES: Record<string, Facing> = {
  e: 'East', east: 'East', ef: 'East', 'e f': 'East', 'east facing': 'East', w: 'West', west: 'West', wf: 'West', 'w f': 'West', 'west facing': 'West',
  n: 'North', north: 'North', nf: 'North', 'n f': 'North', 'north facing': 'North', s: 'South', south: 'South', sf: 'South', 's f': 'South', 'south facing': 'South',
  ne: 'North-East', 'n e': 'North-East', 'north east': 'North-East', northeast: 'North-East', nw: 'North-West', 'n w': 'North-West', 'north west': 'North-West', northwest: 'North-West',
  se: 'South-East', 's e': 'South-East', 'south east': 'South-East', southeast: 'South-East', sw: 'South-West', 's w': 'South-West', 'south west': 'South-West', southwest: 'South-West',
}
export const aliasKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 60)

export function normFacing(raw: unknown, learned: Record<string, string> = {}): Facing | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const k = aliasKey(raw).replace(/\bfacing\b/, '').trim()
  const hit = learned[k] ?? FACING_ALIASES[k] ?? FACING_ALIASES[aliasKey(raw)]
  return (FACINGS as readonly string[]).includes(hit ?? '') ? (hit as Facing) : null
}

export function normAreaUnit(raw: unknown): AreaUnit | null {
  if (typeof raw !== 'string') return null
  const s = raw.toLowerCase().replace(/[\s.]/g, '')
  if (/^(sq?y(ar)?d?s?|syd|squareyards?|gaj|gajam|yards?|yds?)$/.test(s)) return 'sqyd'
  if (/^(sq?f(ee)?t|sft|squarefe+t|sqfeet|ft2)$/.test(s)) return 'sqft'
  return null
}

export function normStatus(raw: unknown, learned: Record<string, string> = {}): DraftUnit['status'] {
  if (typeof raw !== 'string') return 'available'
  const k = aliasKey(raw)
  const l = learned[k]
  if (l && (UNIT_STATUSES as readonly string[]).includes(l)) return l as DraftUnit['status']
  if (/\b(sold|regd|registered|registration done)\b/.test(k)) return 'sold'
  if (/\b(booked|booking|allotted)\b/.test(k)) return 'booked'
  if (/\b(hold|on hold|reserved)\b/.test(k)) return 'on_hold'
  if (/\b(blocked|mortgage|mortgaged|not for sale|nfs)\b/.test(k)) return 'blocked'
  return 'available'
}

/** "₹ 45,00,000", "45 L", "1.2 Cr", "4500/-" → number of rupees. */
export function normAmount(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? raw : null
  if (typeof raw !== 'string' || !raw.trim()) return null
  const t = raw.replace(/(per|\/)\s*(sq\.?\s*(ft|yd|yard)s?|sft|syd|sq\.?yds?|gaj).*$/i, '').trim()
  return parseAmount(t.replace(/\s+(lakhs?|lacs?|crores?|cr|l)\b/i, (m) => m.trim()))
}

export function normArea(raw: unknown): { area: number | null; unit: AreaUnit | null } {
  if (typeof raw === 'number') return { area: Number.isFinite(raw) && raw > 0 ? raw : null, unit: null }
  if (typeof raw !== 'string') return { area: null, unit: null }
  const m = raw.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([a-z.\s]*)/i)
  if (!m) return { area: null, unit: null }
  const n = Number(m[1])
  return { area: n > 0 ? n : null, unit: normAreaUnit(m[2] ?? '') }
}

export function normApproval(raw: string | null): { number: string | null; authority: DraftProject['approvalAuthority'] } {
  if (!raw) return { number: null, authority: null }
  const s = raw.trim()
  const authority = /rera/i.test(s) ? 'RERA' : /hmda/i.test(s) ? 'HMDA' : /dtcp/i.test(s) ? 'DTCP' : null
  return { number: s.replace(/^(rera|hmda|dtcp)\s*(lp|reg(istration)?|approval)?\s*(no\.?|number|#)?\s*[:.-]?\s*/i, '').trim() || null, authority }
}

// ── Review: what still needs attention ─────────────────────────────────────────────────────────────────────────

export interface Review {
  /** Project fields to highlight, with the reason. */
  project: Partial<Record<keyof DraftProject, string>>
  /** Per unit index: problems that block import ("error") and things to double-check ("check"). */
  units: Record<number, { error: string[]; check: string[] }>
  /** Unit codes that appear more than once in the draft, or already exist in the chosen project. */
  duplicates: string[]
  /** Reasons Confirm is not possible yet. */
  blocking: string[]
}

const codeKey = (c: string) => c.trim().toLowerCase()

/** Codes repeated within the draft or already in the project. */
export function duplicateCodes(units: Pick<DraftUnit, 'code'>[], existing: string[] = []): string[] {
  const seen = new Map<string, number>()
  for (const u of units) if (u.code.trim()) seen.set(codeKey(u.code), (seen.get(codeKey(u.code)) ?? 0) + 1)
  const have = new Set(existing.map(codeKey))
  return [...seen.entries()].filter(([k, n]) => n > 1 || have.has(k)).map(([k]) => k)
}

export function reviewDraft(d: Draft, opts: { mode: 'new' | 'existing'; existingCodes?: string[] }): Review {
  const r: Review = { project: {}, units: {}, duplicates: duplicateCodes(d.units, opts.existingCodes), blocking: [] }
  const p = d.project
  if (opts.mode === 'new') {
    if (!p.name) r.project.name = 'Project name is missing'
    if (!p.kind) r.project.kind = 'Choose the project type'
  }
  if (!p.approvalNumber) r.project.approvalNumber = 'No RERA / HMDA / DTCP number found'
  if (p.baseRate == null) r.project.baseRate = 'No base rate found'
  for (const f of p.unsure) r.project[f] ??= 'Check this — it was hard to read'

  const dupes = new Set(r.duplicates)
  d.units.forEach((u, i) => {
    const error: string[] = [], check: string[] = []
    if (!u.code.trim()) error.push('Unit / plot number missing')
    else if (dupes.has(codeKey(u.code))) error.push(opts.existingCodes?.some((c) => codeKey(c) === codeKey(u.code)) ? 'Already in this project' : 'Duplicate unit number')
    if (u.area == null || u.area <= 0) error.push('Area missing')
    if (u.unsure) check.push('Hard to read — check this row')
    if (u.area != null && !u.areaUnit) check.push('Area unit not stated')
    if (error.length || check.length) r.units[i] = { error, check }
  })
  if (opts.mode === 'new' && !p.name) r.blocking.push('Add the project name.')
  if (opts.mode === 'new' && !p.kind) r.blocking.push('Choose the project type.')
  if (d.units.length === 0) r.blocking.push('There are no units to import.')
  const bad = Object.values(r.units).filter((u) => u.error.length).length
  if (bad) r.blocking.push(`${bad} unit${bad === 1 ? '' : 's'} need${bad === 1 ? 's' : ''} fixing (highlighted in red).`)
  return r
}

// ── Commit ──────────────────────────────────────────────────────────────────────────────────────────────────────

export const CommitBodySchema = z.object({
  orgId: z.string().uuid(),
  mode: z.enum(['new', 'existing']),
  projectId: z.string().uuid().nullable(),
  fileKind: z.enum(['pdf', 'png', 'jpeg', 'csv', 'xlsx']),
  fileSha256: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
  /** A draft Production X prepared from a setup request (PDFs and pictures come only this way). */
  requestId: z.string().uuid().nullable().optional(),
  draft: DraftSchema,
  /** Column titles the person matched by hand in a sheet (learned for next time). */
  columns: z.record(z.string().max(60), z.string().max(40)).optional(),
  /** Unrecognised facing / status words the person mapped by hand (learned for next time). */
  learn: z.object({
    facing: z.record(z.string().max(60), z.string().max(40)).optional(),
    status: z.record(z.string().max(60), z.string().max(40)).optional(),
  }).optional(),
})
export type CommitBody = z.infer<typeof CommitBodySchema>

/** The payload project_import_commit takes (migration 20260130). Units adopt the project's category. */
export function toCommitPayload(b: CommitBody) {
  const p = b.draft.project
  const kind = p.kind ?? 'plotted'
  const db = KIND_TO_DB[kind]
  const rules = p.baseRate != null ? [`Base rate: ₹${p.baseRate.toLocaleString('en-IN')} per ${AREA_LABEL[p.baseRateUnit ?? 'sqft']}`, ...p.pricingRules] : p.pricingRules
  const description = [...p.highlights.map((h) => `• ${h}`), ...(rules.length ? ['', 'Pricing:', ...rules.map((r) => `• ${r}`)] : [])].join('\n').slice(0, 4000)
  return {
    mode: b.mode,
    project_id: b.mode === 'existing' ? b.projectId : null,
    file_kind: b.fileKind,
    file_sha256: b.fileSha256 ?? '',
    request_id: b.requestId ?? null,
    source: b.draft.source,
    project: b.mode === 'new' ? {
      name: p.name, category: db.category, type: db.type, location: p.location, city: p.city,
      rera_number: p.approvalNumber, approval_authority: p.approvalAuthority, description: description || null,
      amenities: [], specifications: { base_rate: p.baseRate, base_rate_unit: p.baseRateUnit, pricing_rules: p.pricingRules },
    } : null,
    units: b.draft.units.map((u) => ({
      unit_number: u.code.trim(), phase: u.phase, tower_name: u.tower, floor_number: u.floor, bhk_config: u.bhk,
      area_value: u.area, area_unit: u.areaUnit ?? p.baseRateUnit ?? 'sqft', plot_dimensions: u.dimensions,
      facing: u.facing, is_corner_plot: u.corner, status: u.status,
      base_rate: p.baseRate, total_price: u.price ?? (p.baseRate != null && u.area != null && (u.areaUnit ?? p.baseRateUnit) === p.baseRateUnit ? Math.round(p.baseRate * u.area) : null),
    })),
  }
}

/** Friendly words for the database's refusals (plan limit, duplicates, permissions). */
export function commitErrorMessage(raw: string): { status: number; message: string } {
  if (/plan limit/i.test(raw)) {
    const m = raw.match(/plan limit:\s*(.+?)(\s*Choose a plan.*)?$/i)
    return { status: 402, message: `This import goes over your plan — ${m?.[1] ?? 'your plan limit'} Upgrade on the Plan & billing page, or import fewer units.` }
  }
  const p = raw.match(/project import:\s*(.+)$/i)
  if (p) return { status: /only owners/.test(p[1]) ? 403 : 409, message: p[1].charAt(0).toUpperCase() + p[1].slice(1) + '.' }
  if (/duplicate key|unique/i.test(raw)) return { status: 409, message: 'Some unit numbers are already in this project.' }
  return { status: 500, message: 'The import could not be saved. Nothing was changed — please try again.' }
}
