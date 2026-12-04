// lib/import/smart.ts — smart lead import: read any lead sheet (CSV, TSV, Excel .xlsx/.xls, a Google Sheets download,
// any number of tabs), find the header row, match its columns to RE's lead fields, and clean every value into RE's
// format. Runs in the browser, so the file itself never leaves the person's computer; only the cleaned leads are sent
// to POST /api/leads/import. Column matching, in order:
//   1. saved — what this workspace chose for the same column title last time (lead_import_columns, 20260129)
//   2. rule  — known titles from our template, Sell.Do, LeadSquared, TeleCRM, Facebook/Google lead forms, portals
//   3. shape — what the values look like (phones, e-mails, dates, "50L–1.2Cr")
//   4. rio   — for columns still unknown, Rio suggests a field from the column titles and a few repeated values only
//              (columnProfiles below: never names, phone numbers or e-mail addresses)
// Anything not matched is kept in the lead's notes as "Column: value", so nothing in the file is lost.
import Papa from 'papaparse'
import * as XLSX from 'xlsx'
import { mapCreatedAt, mapSource, mapStatus } from '@/lib/import/crm-mapping'
import { ImportLeadSchema, type ImportLead } from '@/lib/import/lead-row'

export const MAX_FILE_BYTES = 15 * 1024 * 1024
export const MAX_ROWS = 20_000
export const ACCEPTED_EXTENSIONS = ['.csv', '.tsv', '.txt', '.xlsx', '.xls', '.xlsm', '.ods'] as const

/** `lines[i]` is the spreadsheet row number (1-based) of `rows[i]`; `headerRow` is the header's row number. */
export interface Sheet { name: string; headers: string[]; rows: string[][]; headerRow: number; lines?: number[] }

export const FIELD_KEYS = [
  'name', 'first_name', 'last_name', 'phone', 'alt_phone', 'email', 'source', 'status', 'priority', 'budget', 'budget_min',
  'budget_max', 'created_at', 'owner', 'project', 'campaign', 'configuration', 'location', 'notes', 'extra', 'ignore',
] as const
export type FieldKey = typeof FIELD_KEYS[number]

export const FIELDS: Record<FieldKey, { label: string; hint: string }> = {
  name: { label: 'Full name', hint: 'The person’s name' },
  first_name: { label: 'First name', hint: 'Joined with last name' },
  last_name: { label: 'Last name', hint: 'Joined with first name' },
  phone: { label: 'Phone', hint: 'Cleaned to +91… format' },
  alt_phone: { label: 'Other phone', hint: 'Kept in notes' },
  email: { label: 'E-mail', hint: '' },
  source: { label: 'Lead source', hint: 'Facebook, 99acres, walk-in…' },
  status: { label: 'Stage', hint: 'Your CRM’s stage names are translated' },
  priority: { label: 'Priority', hint: 'Hot / warm / cold' },
  budget: { label: 'Budget (range)', hint: 'e.g. 50L–1.2Cr' },
  budget_min: { label: 'Budget from', hint: '' },
  budget_max: { label: 'Budget up to', hint: '' },
  created_at: { label: 'Enquiry date', hint: 'Keeps the original date' },
  owner: { label: 'Salesperson', hint: 'Matched to your team by name or e-mail' },
  project: { label: 'Project', hint: 'Matched to your projects by name' },
  campaign: { label: 'Campaign', hint: '' },
  configuration: { label: 'Configuration (BHK)', hint: 'e.g. 2BHK, 3BHK' },
  location: { label: 'Preferred location', hint: '' },
  notes: { label: 'Notes', hint: '' },
  extra: { label: 'Keep in notes', hint: 'Saved as “Column: value”' },
  ignore: { label: 'Don’t import', hint: '' },
}

/** Fields that only one column can fill; a second column with the same meaning is kept in notes instead. */
const SINGLE_USE = new Set<FieldKey>(['name', 'first_name', 'last_name', 'phone', 'email', 'source', 'status', 'priority', 'budget', 'budget_min', 'budget_max', 'created_at', 'owner', 'project', 'campaign'])

export type MatchedBy = 'saved' | 'rule' | 'shape' | 'rio' | 'you'
export interface ColumnMatch { field: FieldKey; by: MatchedBy }

// ─── Reading files ───────────────────────────────────────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0')
/** A spreadsheet cell as text. Dates keep the time the sheet shows (no timezone shift); long numbers stay whole. */
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return ''
    const d = new Date(Math.round(v.getTime() / 60_000) * 60_000) // Excel stores fractions of a day; 14:05 can read as 14:04:59.9
    const t = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    return d.getHours() || d.getMinutes() ? `${t} ${pad(d.getHours())}:${pad(d.getMinutes())}` : t
  }
  if (typeof v === 'number') return Number.isInteger(v) ? v.toFixed(0) : String(v)
  return String(v).replace(/ /g, ' ').trim()
}

const columnLetter = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : columnLetter(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)))

/** Turn a grid of cells into a sheet: skip title rows above the header, name blank or repeated headers, drop empty rows. */
export function toSheet(name: string, grid: unknown[][]): Sheet | null {
  const all = grid.map((r, i) => ({ cells: (r ?? []).map(cellText), line: i + 1 })).filter((r) => r.cells.some((c) => c !== ''))
  if (all.length === 0) return null
  const rows = all.map((r) => r.cells)
  // The header is the row among the first ten that looks most like titles: text cells, known column names.
  let headerRow = 0, best = -1
  rows.slice(0, 10).forEach((r, i) => {
    const filled = r.filter((c) => c !== '')
    if (filled.length < 2 && rows.length > 1) return
    const score = filled.reduce((s, c) => s + (/^[\d\s.,:/+()-]+$/.test(c) || c.length > 60 ? 0 : 1) + (ruleFor(c) ? 3 : 0), 0)
    if (score > best) { best = score; headerRow = i }
  })
  const width = Math.max(...rows.slice(headerRow).map((r) => r.length))
  const seen = new Map<string, number>()
  const headers = Array.from({ length: width }, (_, i) => {
    const h = rows[headerRow][i] || `Column ${columnLetter(i)}`
    const n = (seen.get(h.toLowerCase()) ?? 0) + 1
    seen.set(h.toLowerCase(), n)
    return n > 1 ? `${h} (${n})` : h
  })
  const body = rows.slice(headerRow + 1).map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''))
  return { name, headers, rows: body, headerRow: all[headerRow].line, lines: all.slice(headerRow + 1).map((r) => r.line) }
}

export function readDelimitedText(text: string, name = 'Sheet 1'): Sheet[] {
  const res = Papa.parse<string[]>(text.replace(/^\ufeff/, ''), { skipEmptyLines: false })
  const s = toSheet(name, res.data)
  return s ? [s] : []
}

export function readWorkbook(data: ArrayBuffer | Uint8Array): Sheet[] {
  const wb = XLSX.read(data, { type: 'array', cellDates: true, dense: true })
  return wb.SheetNames.flatMap((n) => {
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: true, defval: '', blankrows: true })
    const s = toSheet(n, grid)
    return s && s.rows.length > 0 ? [s] : []
  })
}

/** Read an uploaded file into its sheets (tabs). Throws a message the person can act on. */
export async function readLeadFile(file: File): Promise<Sheet[]> {
  const ext = file.name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? ''
  if (file.size > MAX_FILE_BYTES) throw new Error('This file is larger than 15 MB. Split it into smaller files, or remove columns you do not need.')
  if (['.pdf', '.doc', '.docx', '.png', '.jpg', '.jpeg', '.heic'].includes(ext)) {
    throw new Error('PDFs, Word files and photos can’t be read yet. Open the file in Excel or Google Sheets and save it as .xlsx or .csv.')
  }
  if (!(ACCEPTED_EXTENSIONS as readonly string[]).includes(ext)) throw new Error('Upload a spreadsheet: .xlsx, .xls, .csv or .tsv (Google Sheets: File → Download → .xlsx).')
  const sheets = ['.csv', '.tsv', '.txt'].includes(ext) ? readDelimitedText(await file.text()) : readWorkbook(new Uint8Array(await file.arrayBuffer()))
  if (sheets.length === 0) throw new Error('This file has no rows to import.')
  const tooBig = sheets.find((s) => s.rows.length > MAX_ROWS)
  if (tooBig) throw new Error(`“${tooBig.name}” has ${tooBig.rows.length.toLocaleString('en-IN')} rows; the limit is ${MAX_ROWS.toLocaleString('en-IN')} per import. Split the file and import it in parts.`)
  return sheets
}

// ─── Matching columns ────────────────────────────────────────────────────────────────────────────────────────────

/** "Lead Created On (IST)" → "lead created on ist". Also the key a saved choice is stored under. */
export const headerKey = (h: string) => h.toLowerCase().replace(/\(\d+\)$/, '').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 120)

// Order matters: specific meanings first ("project name" is a project, not a name; "follow-up date" is not the
// enquiry date; "alternate mobile" is not the main phone).
const RULES: [RegExp, FieldKey][] = [
  [/^(s ?no|sr ?no|sl ?no|serial( no| number)?|no|row|lead id|id|record id|uid)$/, 'ignore'],
  [/^(first name|fname|given name|first)$/, 'first_name'],
  [/^(last name|lname|surname|family name|last)$/, 'last_name'],
  [/e ?mail/, 'email'],
  [/(alternate|alt|secondary|other|second|2nd|additional|landline|office)\b.*\b(phone|mobile|number|no|contact)|^(alt|alternate)\b/, 'alt_phone'],
  [/(follow ?up|visit|call ?back|next|last|modified|updated|booking|closing|activity|dob|birth|anniversary)\b.*\b(date|on|at|time)|^(next|last) /, 'extra'],
  [/^(min|minimum|from)\b.*budget|budget\b.*\b(min|minimum|from)\b/, 'budget_min'],
  [/^(max|maximum|to|upto|up to)\b.*budget|budget\b.*\b(max|maximum|to|upto)\b/, 'budget_max'],
  [/(phone|mobile|^mob\b|contact (no|number)|^contact$|\bcell\b|whats ?app|^tel(ephone)?\b|^number$|ph no)/, 'phone'],
  [/(created|enquiry|inquiry|enquired|lead|generated|submitted|received|registration|capture)\b.*\b(date|on|at|time)|^(date|timestamp|created|created time|time)$|date of (enquiry|inquiry)/, 'created_at'],
  [/budget|price range|^price$|investment|affordab/, 'budget'],
  [/campaign|ad ?set|^ad name$|utm campaign/, 'campaign'],
  [/(^|\b)(status|stage|disposition|outcome|lead status|lead stage|call status)\b/, 'status'],
  [/(source|channel|medium|lead from|portal|^platform$)/, 'source'],
  [/(priority|temperature|hot ?cold|lead quality|rating|lead score)/, 'priority'],
  [/(owner|assigned|sales ?person|sales ?exec|sales ?rep|^agent|^rm\b|relationship manager|handled by|executive|tele ?caller|pre ?sales|attended by|employee|counsel?lor)/, 'owner'],
  [/(bhk|configuration|^config|typology|unit type|flat type|apartment type|property type|requirement type)/, 'configuration'],
  [/(project|venture|^property$|property name|site name|interested in|layout)/, 'project'],
  [/(location|locality|preferred area|^city$|^region$|^zone$|^address$|pin ?code|^area$)/, 'location'],
  [/(notes?|remarks?|comments?|requirement|description|message|feedback|query|details|summary)/, 'notes'],
  [/(^|\b)(name|customer|client|lead|buyer|prospect|contact person|full name|enquirer)\b/, 'name'],
]

export function ruleFor(header: string): FieldKey | null {
  const k = headerKey(header)
  if (!k) return null
  for (const [re, f] of RULES) if (re.test(k)) return f
  return null
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i
const looksPhone = (v: string) => /^[\s()+\-.\d/]+$/.test(v) && v.replace(/\D/g, '').length >= 10 && v.replace(/\D/g, '').length <= 13
const looksAmount = (v: string) => /\d\s*(l|lac|lacs|lakh|lakhs|cr|crore|crores)\b/i.test(v)
const looksDate = (v: string) => /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/.test(v) || /^\d{1,2}[\s-][a-z]{3,9}[\s-,]+\d{2,4}/i.test(v)

/** What a column's values look like, from up to 50 non-empty values. */
export function columnShape(values: string[]): 'empty' | 'email' | 'phone' | 'date' | 'amount' | 'number' | 'text' {
  const vs = values.filter((v) => v !== '').slice(0, 50)
  if (vs.length === 0) return 'empty'
  const share = (f: (v: string) => boolean) => vs.filter(f).length / vs.length
  if (share((v) => EMAIL.test(v)) >= 0.8) return 'email'
  if (share(looksPhone) >= 0.8) return 'phone'
  if (share(looksDate) >= 0.8) return 'date'
  if (share(looksAmount) >= 0.6) return 'amount'
  if (share((v) => /^-?[\d,.]+$/.test(v)) >= 0.8) return 'number'
  return 'text'
}

const SHAPE_FIELD: Partial<Record<ReturnType<typeof columnShape>, FieldKey>> = { email: 'email', phone: 'phone', date: 'created_at', amount: 'budget' }

/** Match every column: saved choice, then a known title, then the look of its values; anything else is kept in notes. */
export function autoMatch(sheet: Sheet, saved: Record<string, FieldKey> = {}): ColumnMatch[] {
  const used = new Set<FieldKey>()
  const take = (f: FieldKey, by: MatchedBy): ColumnMatch => {
    if (SINGLE_USE.has(f) && used.has(f)) return f === 'phone' ? { field: 'alt_phone', by } : { field: 'extra', by }
    used.add(f)
    return { field: f, by }
  }
  const out: (ColumnMatch | null)[] = sheet.headers.map(() => null)
  // Saved choices and known titles claim their fields before values are sniffed.
  sheet.headers.forEach((h, i) => { const s = saved[headerKey(h)]; if (s && (FIELD_KEYS as readonly string[]).includes(s)) out[i] = take(s, 'saved') })
  sheet.headers.forEach((h, i) => { if (!out[i]) { const r = ruleFor(h); if (r) out[i] = take(r, 'rule') } })
  return out.map((m, i) => {
    if (m) return m
    const shape = columnShape(sheet.rows.map((r) => r[i]))
    if (shape === 'empty') return { field: 'ignore', by: 'shape' }
    const f = SHAPE_FIELD[shape]
    return f && !(SINGLE_USE.has(f) && used.has(f)) ? take(f, 'shape') : { field: 'extra', by: 'shape' }
  })
}

/** What Rio may see about one column: its title, the shape of its values, and up to 3 repeated values (stages,
 *  sources…). Values that could identify a person — anything with an @, 6+ digits, or in a column of mostly unique
 *  values such as names — are never included. */
export interface ColumnProfile { index: number; header: string; shape: string; distinct: 'few' | 'many'; samples: string[] }
export const isSafeSample = (v: string) => v.length > 0 && v.length <= 40 && !v.includes('@') && !/\d{6,}/.test(v.replace(/[\s-]/g, '')) && !/https?:|www\./i.test(v)

export function columnProfiles(sheet: Sheet, indexes: number[]): ColumnProfile[] {
  return indexes.map((i) => {
    const values = sheet.rows.map((r) => r[i]).filter((v) => v !== '')
    const counts = new Map<string, number>()
    for (const v of values.slice(0, 2000)) counts.set(v, (counts.get(v) ?? 0) + 1)
    // Only values repeated 3+ times in a column that is clearly a short list (stages, sources, yes/no): a column of
    // names never qualifies, even when a duplicate lead repeats a name.
    const top = [...counts.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 3)
    const few = values.length >= 5 && counts.size / values.length <= 0.3 && top.reduce((s, [, n]) => s + n, 0) / values.length >= 0.3
    const shape = columnShape(values)
    const samples = few && shape === 'text' ? top.map(([v]) => v).filter(isSafeSample) : []
    return { index: i, header: sheet.headers[i].slice(0, 80), shape, distinct: few ? 'few' : 'many', samples }
  })
}

/** Columns worth asking Rio about: not chosen by the person, not saved, not matched by a known title. */
export const columnsForRio = (matches: ColumnMatch[]) => matches.flatMap((m, i) => (m.by === 'shape' && m.field !== 'ignore' ? [i] : []))

/** Apply Rio's suggestions without overriding a person's choice, a saved choice or a known title. */
export function applySuggestions(matches: ColumnMatch[], suggestions: { index: number; field: FieldKey }[]): ColumnMatch[] {
  const next = matches.map((m) => ({ ...m }))
  const used = new Set(next.filter((m) => m.field !== 'extra' && m.field !== 'ignore').map((m) => m.field))
  for (const s of suggestions) {
    const cur = next[s.index]
    if (!cur || cur.by !== 'shape' || !(FIELD_KEYS as readonly string[]).includes(s.field)) continue
    if (SINGLE_USE.has(s.field) && used.has(s.field) && cur.field !== s.field) continue
    if (cur.field !== 'extra' && cur.field !== 'ignore') used.delete(cur.field)
    next[s.index] = { field: s.field, by: 'rio' }
    used.add(s.field)
  }
  return next
}

// ─── Cleaning values ─────────────────────────────────────────────────────────────────────────────────────────────

/** "(+91)-98765 43210", "098765-43210", "919876543210", "98765 43210 / 91234 56789" → "+919876543210" (+ the others). */
export function cleanPhone(raw: string): { phone: string | null; others: string[]; error?: string } {
  const s = raw.trim()
  if (!s) return { phone: null, others: [], error: 'Phone is missing' }
  if (/\d[.,]?\d*e\+\d+/i.test(s)) return { phone: null, others: [], error: 'Excel shortened this number (it shows “E+”). Type the full number.' }
  const parts = s.split(/\s*(?:[/,;|\n]|\bor\b|\band\b)\s*/i).filter((p) => p.replace(/\D/g, '').length >= 7)
  const norm = (p: string): string | null => {
    let plus = /^\W*(\+|00)/.test(p)
    let d = p.replace(/\D/g, '')
    if (/^\W*00/.test(p) && !/^\W*\+/.test(p)) d = d.slice(2)
    if (!plus) {
      if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
      if (d.length === 12 && d.startsWith('91')) plus = true
      else if (d.length === 10 && /^[6-9]/.test(d)) { d = `91${d}`; plus = true }
    } else if (d.length === 13 && d.startsWith('910')) d = `91${d.slice(3)}`
    if (d.length < 7 || d.length > 15) return null
    return plus ? `+${d}` : d
  }
  const cleaned = parts.map(norm)
  if (!cleaned[0]) return { phone: null, others: [], error: parts.length ? 'Phone has too many or too few digits' : 'Phone needs at least 7 digits' }
  return { phone: cleaned[0], others: cleaned.slice(1).filter((p): p is string => !!p) }
}

const UNIT: [RegExp, number][] = [[/^(cr|crs|crore|crores|c)$/, 1e7], [/^(l|lac|lacs|lakh|lakhs|lk)$/, 1e5], [/^(k|thousand)$/, 1e3], [/^(m|mn|million)$/, 1e6]]

/** "1.2 Cr" → 12000000, "75 lakhs" → 7500000, "85,00,000" → 8500000. A bare small number uses the column's unit. */
export function parseAmount(token: string, unitHint = 1): number | null {
  const t = token.toLowerCase().replace(/₹|rs\.?|inr|\/-/g, '').replace(/[,\s]/g, '')
  const m = t.match(/^(\d+(?:\.\d+)?)([a-z]*)$/)
  if (!m) return null
  const n = Number(m[1])
  if (!m[2]) return n < 1000 && unitHint > 1 ? Math.round(n * unitHint) : n
  const u = UNIT.find(([re]) => re.test(m[2]))
  return u ? Math.round(n * u[1]) : null
}

/** "50L–1.2Cr", "50-60 lakhs", "Above 1 Cr", "upto 80L", "85,00,000" → { min, max }. Unreadable → kept as text. */
export function parseBudget(raw: string, header = ''): { min: number | null; max: number | null; unreadable?: boolean } {
  const s = raw.toLowerCase().trim()
  if (!s) return { min: null, max: null }
  const h = headerKey(header)
  const hint = /\b(cr|crore|crores|in cr)\b/.test(h) ? 1e7 : /\b(l|lac|lacs|lakh|lakhs|in lakhs?)\b/.test(h) ? 1e5 : 1
  const atLeast = /^(above|over|more than|min(imum)?|from|starting( from)?|>)\s*|\+$/.test(s)
  const atMost = /^(under|below|up ?to|less than|max(imum)?|within|<)\s*/.test(s)
  const body = s.replace(/^(above|over|more than|minimum|min|from|starting from|starting|under|below|up ?to|less than|maximum|max|within|[<>])\s*/, '').replace(/\+$/, '').trim()
  const parts = body.split(/\s*(?:-|–|—|\bto\b)\s*/).filter(Boolean)
  if (parts.length === 2) {
    const unitOf = (p: string) => p.toLowerCase().replace(/[\d.,\s₹]/g, '')
    const second = unitOf(parts[1])
    const a = parseAmount(unitOf(parts[0]) ? parts[0] : `${parts[0]}${second}`, hint)
    const b = parseAmount(parts[1], hint)
    if (a === null || b === null) return { min: null, max: null, unreadable: true }
    return { min: Math.min(a, b), max: Math.max(a, b) }
  }
  const v = parts.length === 1 ? parseAmount(parts[0], hint) : null
  if (v === null) return { min: null, max: null, unreadable: true }
  if (atLeast) return { min: v, max: null }
  if (atMost) return { min: null, max: v }
  return { min: v, max: v }
}

export function mapPriority(raw: string): 'low' | 'medium' | 'high' {
  const s = raw.toLowerCase().trim()
  if (/^(hot|high|a|urgent|very high|p1|1)$/.test(s) || /\bhot\b|high/.test(s)) return 'high'
  if (/^(cold|low|c|p3|3)$/.test(s) || /\bcold\b|low/.test(s)) return 'low'
  return 'medium'
}

/** "16/11/2026 2:05 PM" (day first, as Indian sheets write it) → ISO, read in this computer's timezone like the dates
 *  Excel stores, so a lead keeps the clock time the sheet shows. Other formats go to mapCreatedAt as they are. */
export function localDateTime(v: string): string | null {
  const m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])?\.?m?\.?)?$/i)
  const iso = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/)
  let y: number, mo: number, d: number, h = 0, mi = 0, sec = 0
  if (m) {
    y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]); mo = Number(m[2]); d = Number(m[1])
    h = Number(m[4] ?? 0); mi = Number(m[5] ?? 0); sec = Number(m[6] ?? 0)
    const ap = m[7]?.toLowerCase()
    if (ap === 'p' && h < 12) h += 12
    if (ap === 'a' && h === 12) h = 0
  } else if (iso) {
    y = Number(iso[1]); mo = Number(iso[2]); d = Number(iso[3]); h = Number(iso[4] ?? 0); mi = Number(iso[5] ?? 0); sec = Number(iso[6] ?? 0)
  } else return null
  const t = new Date(y, mo - 1, d, h, mi, sec)
  if (Number.isNaN(t.getTime()) || t.getMonth() !== mo - 1 || t.getDate() !== d || h > 23 || mi > 59) return null
  return t.toISOString()
}

const splitList = (v: string) => [...new Set(v.split(/\s*(?:[,/;|&+]|\band\b|\bor\b)\s*/i).map((x) => x.trim().slice(0, 60)).filter(Boolean))].slice(0, 10)

// ─── Building leads ──────────────────────────────────────────────────────────────────────────────────────────────

export interface RowFix { name?: string; phone?: string; email?: string }
export interface PreparedRow {
  /** The row number as the spreadsheet shows it (1-based, header included). */
  line: number
  lead: ImportLead | null
  draft: { name: string; phone: string; email: string }
  errors: { field: 'name' | 'phone' | 'email' | 'row'; message: string }[]
  warnings: string[]
}

/** Clean every row with the chosen column matches. `fixes` are the person's corrections, by line. */
export function prepareRows(sheet: Sheet, matches: ColumnMatch[], fixes: Record<number, RowFix> = {}): PreparedRow[] {
  const cols = (f: FieldKey) => matches.flatMap((m, i) => (m.field === f ? [i] : []))
  const first = (row: string[], f: FieldKey) => { for (const i of cols(f)) if (row[i]) return { value: row[i], header: sheet.headers[i] }; return null }
  const seenPhones = new Map<string, number>()
  const out: PreparedRow[] = []
  sheet.rows.forEach((row, r) => {
    const line = sheet.lines?.[r] ?? sheet.headerRow + r + 1
    if (!matches.some((m, i) => m.field !== 'ignore' && row[i])) return
    const fix = fixes[line] ?? {}
    const notes: string[] = []
    const warnings: string[] = []
    const errors: PreparedRow['errors'] = []

    const name = (fix.name ?? (first(row, 'name')?.value || [first(row, 'first_name')?.value, first(row, 'last_name')?.value].filter(Boolean).join(' '))).replace(/\s+/g, ' ').trim()
    const phoneRaw = fix.phone ?? first(row, 'phone')?.value ?? ''
    const ph = cleanPhone(phoneRaw)
    if (ph.error) errors.push({ field: 'phone', message: ph.error })
    const others = [...ph.others, ...cols('alt_phone').flatMap((i) => (row[i] ? [cleanPhone(row[i]).phone ?? row[i]] : []))]
    if (others.length) notes.push(`Other phone: ${[...new Set(others)].join(', ')}`)

    let email = (fix.email ?? first(row, 'email')?.value ?? '').trim().toLowerCase().replace(/^mailto:/, '')
    if (email && !EMAIL.test(email)) {
      if (fix.email !== undefined) errors.push({ field: 'email', message: 'Not a valid e-mail address' })
      else { notes.push(`E-mail as written: ${email}`); warnings.push('E-mail looked wrong; kept in notes'); email = '' }
    }

    const src = first(row, 'source')?.value ?? ''
    const source = src ? mapSource(src) : 'csv_import'
    if (src && source === 'other') notes.push(`Original source: ${src}`)
    const stage = first(row, 'status')?.value ?? ''
    if (stage) notes.push(`Original stage: ${stage}`)

    let budgetMin: number | null = null, budgetMax: number | null = null
    const b = first(row, 'budget')
    if (b) { const p = parseBudget(b.value, b.header); budgetMin = p.min; budgetMax = p.max; if (p.unreadable) notes.push(`Budget: ${b.value}`) }
    const from = first(row, 'budget_min')
    if (from) { const p = parseBudget(from.value, from.header); const v = p.min ?? p.max; if (v !== null) budgetMin = v; else notes.push(`${from.header}: ${from.value}`) }
    const upTo = first(row, 'budget_max')
    if (upTo) { const p = parseBudget(upTo.value, upTo.header); const v = p.max ?? p.min; if (v !== null) budgetMax = v; else notes.push(`${upTo.header}: ${upTo.value}`) }
    if (budgetMin !== null && budgetMax !== null && budgetMin > budgetMax) [budgetMin, budgetMax] = [budgetMax, budgetMin]

    const dateCell = first(row, 'created_at')
    const createdAt = dateCell ? mapCreatedAt(localDateTime(dateCell.value) ?? dateCell.value) : null
    if (dateCell && !createdAt) { notes.push(`Enquiry date as written: ${dateCell.value}`); warnings.push('Date not understood; the import time is used') }

    for (const i of cols('notes')) if (row[i]) notes.unshift(row[i])
    for (const i of cols('extra')) if (row[i]) notes.push(`${sheet.headers[i]}: ${row[i]}`)
    let noteText = notes.join('\n')
    if (noteText.length > 2000) { noteText = `${noteText.slice(0, 1990)}…`; warnings.push('Notes were cut to 2,000 characters') }

    const configs = cols('configuration').flatMap((i) => (row[i] ? splitList(row[i]) : []))
    const locations = cols('location').flatMap((i) => (row[i] ? splitList(row[i]) : []))

    const candidate = {
      name, phone: ph.phone ?? phoneRaw.trim(), email: email || null, source, status: mapStatus(stage),
      priority: mapPriority(first(row, 'priority')?.value ?? ''), budget_min: budgetMin, budget_max: budgetMax,
      notes: noteText || null, created_at: createdAt, owner: first(row, 'owner')?.value.slice(0, 200) ?? null,
      project_name: first(row, 'project')?.value.slice(0, 200) ?? null, campaign_name: first(row, 'campaign')?.value.slice(0, 200) ?? null,
      req_configurations: configs.length ? [...new Set(configs)].slice(0, 10) : null, req_locations: locations.length ? [...new Set(locations)].slice(0, 10) : null,
    }
    const parsed = ImportLeadSchema.safeParse(candidate)
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const f = String(issue.path[0])
        const field = f === 'name' || f === 'phone' || f === 'email' ? f : 'row'
        if (field !== 'row' && errors.some((e) => e.field === field)) continue
        errors.push({ field, message: issue.message })
      }
    }
    if (ph.phone && errors.length === 0) {
      const dupe = seenPhones.get(ph.phone)
      if (dupe) errors.push({ field: 'phone', message: `Same phone as row ${dupe}` })
      else seenPhones.set(ph.phone, line)
    }
    out.push({ line, lead: errors.length === 0 && parsed.success ? parsed.data : null, draft: { name, phone: phoneRaw, email }, errors, warnings })
  })
  return out
}

/** Every column choice worth remembering for this workspace (title → field). */
export function choicesToSave(sheet: Sheet, matches: ColumnMatch[]): { header: string; field: FieldKey }[] {
  return matches.flatMap((m, i) => (m.by === 'you' || m.by === 'rio' ? [{ header: headerKey(sheet.headers[i]), field: m.field }] : [])).filter((c) => c.header)
}
