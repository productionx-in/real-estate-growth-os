// lib/import/project-local.ts — reads a project + inventory draft without any AI model (pure: no I/O):
//   • sheets (CSV/XLSX): always — columns matched by the workspace's learned titles, then by built-in rules;
//   • text PDFs: when every AI provider is down or rate-limited — approval numbers, ₹ rates per Sq.Yd/Sq.Ft, BHK,
//     facing and table rows are picked out of the PDF's text lines (lib/import/project-pdf.ts).
// What this cannot read stays empty for the person to fill in on the review screen.
import type { Sheet } from '@/lib/import/smart'
import { headerKey } from '@/lib/import/smart'
import {
  aliasKey, emptyProject, emptyUnit, normAmount, normApproval, normArea, normAreaUnit, normFacing, normStatus,
  type AreaUnit, type Draft, type DraftProject, type DraftUnit, type ProjectKind,
} from '@/lib/import/project-draft'

export const UNIT_FIELDS = ['code', 'phase', 'tower', 'floor', 'bhk', 'area', 'dimensions', 'facing', 'corner', 'price', 'rate', 'status', 'ignore'] as const
export type UnitField = typeof UNIT_FIELDS[number]
export const UNIT_FIELD_LABEL: Record<UnitField, string> = {
  code: 'Unit / plot number', phase: 'Phase / block', tower: 'Tower', floor: 'Floor', bhk: 'BHK / type', area: 'Area',
  dimensions: 'Dimensions', facing: 'Facing', corner: 'Corner', price: 'Price', rate: 'Rate per area', status: 'Status', ignore: 'Don’t import',
}

/** Learned per-workspace aliases (project_import_aliases), by kind. */
export interface Learned { column: Record<string, string>; facing: Record<string, string>; status: Record<string, string>; area_unit: Record<string, string> }
export const noLearned = (): Learned => ({ column: {}, facing: {}, status: {}, area_unit: {} })

// Ordered: the first rule that matches a column title wins.
const RULES: [RegExp, UnitField][] = [
  [/^(s\s*no|sl\s*no|sr\s*no|serial|sno|s no|no)$/, 'ignore'],
  [/corner/, 'corner'],
  [/dimension|\bdim\b|measurement|\bl\s*x\s*b\b|east\s*west|north\s*south/, 'dimensions'],
  [/facing|direction|\bface\b/, 'facing'],
  [/(rate|price)\s*(per|\/)|per\s*(sq|sft|syd|yard|gaj)|\brate\b|\bpsf\b/, 'rate'],
  [/status|availability|available|sold|booked/, 'status'],
  [/phase|block|sector|pocket/, 'phase'],
  [/tower|wing|building|bldg/, 'tower'],
  [/floor|level/, 'floor'],
  [/bhk|config|bed|unit\s*type|\btype\b/, 'bhk'],
  [/(plot|unit|flat|villa|shop|apartment|apt|house|office)\s*(no|number|code|id)?$|^(plot|unit|flat|villa)\b|^(no|number|code)$/, 'code'],
  [/area|size|extent|sq\s*(yd|yard|ft)|sft|syd|yards|gaj|carpet|built\s*up|sba/, 'area'],
  [/price|amount|total|cost|value|consideration|\bbsp\b/, 'price'],
]

export function unitFieldFor(title: string, learned: Learned = noLearned()): UnitField | null {
  const k = headerKey(title)
  const l = learned.column[aliasKey(title)]
  if (l && (UNIT_FIELDS as readonly string[]).includes(l)) return l as UnitField
  for (const [re, f] of RULES) if (re.test(k)) return f
  return null
}

/** One field per column; a field other than ignore is used once (the first column wins). */
export function matchUnitColumns(headers: string[], learned: Learned = noLearned()): (UnitField | null)[] {
  const used = new Set<UnitField>()
  return headers.map((h) => {
    const f = unitFieldFor(h, learned)
    if (!f || (f !== 'ignore' && used.has(f))) return null
    if (f !== 'ignore') used.add(f)
    return f
  })
}

const truthy = (s: string) => /^(y|yes|true|1|corner|✓|✔)$/i.test(s.trim())

/** Unit rows from a table (sheet rows or PDF table lines) and the column matches. */
export function unitsFromRows(headers: string[], rows: string[][], fields: (UnitField | null)[], learned: Learned = noLearned()) {
  const unitFromHeader = (f: UnitField): AreaUnit | null => {
    const i = fields.indexOf(f)
    return i < 0 ? null : normAreaUnit(headers[i].replace(/.*[(\[]\s*|\s*[)\]].*/g, '')) ?? normAreaUnit(headers[i].split(/\s+in\s+/i)[1] ?? '') ?? (/(sq\.?\s*y|syd|yards|gaj)/i.test(headers[i]) ? 'sqyd' : /(sq\.?\s*f|sft|feet)/i.test(headers[i]) ? 'sqft' : null)
  }
  const areaUnitHint = unitFromHeader('area')
  const unknown = { facing: new Set<string>(), status: new Set<string>() }
  const units: DraftUnit[] = []
  for (const r of rows) {
    const get = (f: UnitField) => { const i = fields.indexOf(f); return i < 0 ? '' : (r[i] ?? '').trim() }
    if (fields.every((f, i) => !f || f === 'ignore' || !(r[i] ?? '').trim())) continue
    // Skip repeated header rows and totals.
    if (/^(total|grand total|sub\s*total)/i.test(get('code')) || unitFieldFor(get('code')) === 'code' && !/\d/.test(get('code'))) continue
    const u = emptyUnit()
    u.code = get('code').slice(0, 60)
    u.phase = get('phase') || null
    u.tower = get('tower') || null
    const fl = get('floor').match(/-?\d+/); u.floor = fl ? Math.max(-5, Math.min(300, Number(fl[0]))) : (/ground|^g$/i.test(get('floor')) ? 0 : null)
    u.bhk = get('bhk') || null
    const a = normArea(get('area')); u.area = a.area; u.areaUnit = a.unit ?? areaUnitHint
    u.dimensions = get('dimensions') || null
    const fRaw = get('facing'); u.facing = normFacing(fRaw, learned.facing); if (fRaw && !u.facing) unknown.facing.add(fRaw)
    u.corner = truthy(get('corner')) || /corner/i.test(fRaw)
    const sRaw = get('status'); u.status = normStatus(sRaw, learned.status)
    if (sRaw && u.status === 'available' && !/avail|open|vacant|unsold|^-$/i.test(sRaw)) unknown.status.add(sRaw)
    u.price = normAmount(get('price'))
    const rate = normAmount(get('rate'))
    if (u.price == null && rate != null && u.area != null) u.price = Math.round(rate * u.area)
    units.push(u)
  }
  return { units, unknown: { facing: [...unknown.facing].slice(0, 30), status: [...unknown.status].slice(0, 30) } }
}

const kindFrom = (text: string): ProjectKind | null =>
  /\bvillas?\b|row\s*houses?|independent\s+houses?/i.test(text) ? 'villa'
    : /\b(plot(ted)?|venture|layout|open\s+plots?)\b/i.test(text) ? 'plotted'
    : /\b(apartments?|flats?|towers?|\d\s*bhk)\b/i.test(text) ? 'apartment'
    : /\b(shops?|offices?|commercial|retail)\b/i.test(text) ? 'commercial' : null

/** A draft from a sheet. The sheet's rows are kept by the caller so the person can re-match columns. */
export function draftFromSheet(sheet: Sheet, learned: Learned = noLearned(), fields = matchUnitColumns(sheet.headers, learned)) {
  const { units, unknown } = unitsFromRows(sheet.headers, sheet.rows, fields, learned)
  const project = emptyProject()
  project.kind = kindFrom(sheet.headers.join(' ') + ' ' + units.slice(0, 20).map((u) => u.bhk ?? '').join(' '))
  if (units.some((u) => u.bhk && /bhk/i.test(u.bhk))) project.kind = 'apartment'
  const draft: Draft = { project, units, source: 'sheet', layoutImage: false, notes: [] }
  return { draft, fields, unknown }
}

// ── Text PDFs ────────────────────────────────────────────────────────────────────────────────────────────────────

const APPROVAL = /\b(RERA|HMDA|DTCP)\b[^|\n]{0,40}?(?:No\.?|Number|Reg(?:istration)?\.?|LP\s*No\.?|Approval)?\s*[:.\-#]?\s*([A-Z0-9][A-Z0-9/\-.]{4,40})/i
const RATE = /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)\s*(?:\/-)?\s*(?:per|\/|psf)?\s*(sq\.?\s*yds?|sq\.?\s*yards?|syd|square\s*yards?|gaj|sq\.?\s*ft|sft|square\s*feet)/i
const PRICING_RULE = /\b(plc|preferred\s+location|floor\s*rise|corner|east\s*facing|park\s*facing|amenit(y|ies)|club\s*house|infra(structure)?|development\s+charges|car\s*park(ing)?|gst|registration)\b/i

export function draftFromPdfText(lines: string[], learned: Learned = noLearned()): Draft {
  const all = lines.join('\n')
  const project: DraftProject = emptyProject()
  const ap = all.match(APPROVAL)
  if (ap) { const n = normApproval(`${ap[1]} ${ap[2]}`); project.approvalNumber = n.number; project.approvalAuthority = n.authority }
  const rate = all.match(RATE)
  if (rate) { project.baseRate = Number(rate[1].replace(/,/g, '')); project.baseRateUnit = normAreaUnit(rate[2]) }
  project.kind = kindFrom(all)
  const nameLine = lines.slice(0, 15).find((l) => !l.includes('|') && /^[A-Za-z][A-Za-z&'’.\s-]{2,58}$/.test(l) && l.split(/\s+/).length <= 7 && !/price|list|rate|sheet|brochure|phase|layout/i.test(l))
  project.name = nameLine?.trim() ?? null
  const loc = all.match(/(?:location|address|located\s+at|site\s+address)\s*[:\-]\s*([^\n|]{3,120})/i)
  project.location = loc?.[1].trim() ?? null
  project.pricingRules = lines.filter((l) => PRICING_RULE.test(l) && l.length <= 200).slice(0, 20)
  project.unsure = ['name', 'kind', 'location', 'approvalNumber', 'baseRate'].filter((k) => k === 'name' || (k === 'kind' && project.kind) || (k === 'location' && project.location)) as DraftProject['unsure']

  // Tables: a line split by " | " whose titles match unit fields, followed by rows with as many cells.
  const units: DraftUnit[] = []
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i].split(' | ').map((s) => s.trim())
    if (head.length < 2) continue
    const fields = matchUnitColumns(head, learned)
    if (!fields.includes('code') || !(fields.includes('area') || fields.includes('price') || fields.includes('facing'))) continue
    const rows: string[][] = []
    let j = i + 1
    for (; j < lines.length; j++) {
      const cells = lines[j].split(' | ').map((s) => s.trim())
      if (cells.length < Math.max(2, head.length - 1)) { if (rows.length) break; else continue }
      if (cells.length > head.length + 1) break
      rows.push(cells)
    }
    units.push(...unitsFromRows(head, rows, fields, learned).units)
    i = j - 1
  }
  // No table titles: lines that start with a plot/unit number followed by an area ("Plot 12  200 Sq.Yds  East").
  if (units.length === 0) {
    const ROW = /^(?:(?:plot|unit|flat|villa)\s*(?:no\.?)?\s*[:#-]?\s*)?([A-Z]?-?\d{1,4}[A-Z]?)\b[\s|,-]+(\d{2,5}(?:\.\d+)?)\s*(sq\.?\s*yds?|syd|sq\.?\s*yards?|gaj|sq\.?\s*ft|sft)?\b(.*)$/i
    for (const l of lines) {
      const m = l.match(ROW)
      if (!m) continue
      const u = emptyUnit()
      u.code = m[1]; u.area = Number(m[2]); u.areaUnit = normAreaUnit(m[3] ?? '') ?? project.baseRateUnit
      const rest = m[4] ?? ''
      const f = rest.match(/\b(north|south|east|west)(\s*-?\s*(east|west))?\b|\b(ne|nw|se|sw|e|w|n|s)\s*\/?\s*f\b/i)
      u.facing = f ? normFacing(f[0].replace(/\s*\/?\s*f$/i, ''), learned.facing) : null
      u.corner = /corner/i.test(rest)
      u.status = normStatus(rest, learned.status)
      const bhk = rest.match(/\b\d(\.\d)?\s*bhk\b/i); u.bhk = bhk ? bhk[0].toUpperCase().replace(/\s+/g, ' ') : null
      const price = rest.match(/(?:₹|rs\.?)\s*[\d,.]+\s*(?:l|lakhs?|cr|crores?)?/i); u.price = price ? normAmount(price[0]) : null
      u.unsure = true
      units.push(u)
    }
  }
  const notes = ['Extracted locally — please review carefully. Rio’s AI reader was unavailable, so only clearly printed text and tables were read.']
  return { project, units: units.slice(0, 5000), source: 'local', layoutImage: false, notes }
}
