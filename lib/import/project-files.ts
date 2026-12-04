// lib/import/project-files.ts — what the project importer accepts, decided from the file's bytes (pure: no I/O).
// The browser's name and type are hints only. PDFs: at most 10 MB and 10 pages. PNG/JPG: at most 10 MB. CSV/XLSX:
// at most 15 MB and 5,000 rows. Nothing is stored: the file is read in memory and dropped after the draft is made.
import { sniffKind } from '@/lib/plots/files'

export const IMPORT_LIMITS = {
  pdfBytes: 10 * 1024 * 1024,
  imageBytes: 10 * 1024 * 1024,
  sheetBytes: 15 * 1024 * 1024,
  pdfPages: 10,
  sheetRows: 5000,
  /** Images are shrunk to this long edge before an AI model sees them. */
  imageLongEdge: 2000,
  /** AI reads per workspace per rolling 24 hours (a cached re-upload does not count). */
  aiPerDay: 20,
} as const

export type ImportFileKind = 'pdf' | 'png' | 'jpeg' | 'csv' | 'xlsx'
export const KIND_NAME: Record<ImportFileKind, string> = { pdf: 'PDF', png: 'PNG image', jpeg: 'JPG image', csv: 'CSV file', xlsx: 'Excel file' }

const MB = (n: number) => `${Math.round(n / 1024 / 1024)} MB`

/** The kind the bytes really are, or a plain-language reason they are not accepted. */
export function classifyImportFile(bytes: Uint8Array, name: string): { ok: true; kind: ImportFileKind } | { ok: false; error: string } {
  if (bytes.length === 0) return { ok: false, error: 'The file is empty.' }
  const doc = sniffKind(bytes)
  const lower = name.toLowerCase()
  let kind: ImportFileKind | null = doc
  if (!kind && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04 && /\.xlsx$/.test(lower)) kind = 'xlsx'
  if (!kind && /\.(csv|txt)$/.test(lower) && looksLikeText(bytes)) kind = 'csv'
  if (!kind) {
    if (/\.(docx?|pptx?)$/.test(lower)) return { ok: false, error: 'Word and PowerPoint files aren’t supported. Save the brochure as a PDF, or the price list as Excel or CSV.' }
    if (/\.(heic|webp|gif|tiff?)$/.test(lower)) return { ok: false, error: 'This image type isn’t supported. Upload a PNG or JPG (a screenshot works).' }
    return { ok: false, error: 'Upload a PDF, a PNG or JPG image, or a CSV or Excel (.xlsx) file.' }
  }
  const cap = kind === 'pdf' ? IMPORT_LIMITS.pdfBytes : kind === 'png' || kind === 'jpeg' ? IMPORT_LIMITS.imageBytes : IMPORT_LIMITS.sheetBytes
  if (bytes.length > cap) return { ok: false, error: `This ${KIND_NAME[kind]} is ${MB(bytes.length)}; the limit is ${MB(cap)}.${kind === 'pdf' ? ' Upload just the price-sheet or layout pages.' : ''}` }
  return { ok: true, kind }
}

/** The friendly page-limit message (shown instead of a generic upload error). */
export function tooManyPagesMessage(pages: number) {
  return `This PDF has ${pages} pages. Rio reads up to ${IMPORT_LIMITS.pdfPages} pages at a time — upload just the price-sheet and layout pages (most PDF viewers can “Print → Save as PDF” a page range).`
}

function looksLikeText(b: Uint8Array) {
  const n = Math.min(b.length, 4096)
  let bad = 0
  for (let i = 0; i < n; i++) { const c = b[i]; if (c === 0 || (c < 9) || (c > 13 && c < 32)) bad++ }
  return bad === 0
}

/** Lowercase hex SHA-256 of the bytes (Web Crypto: works on the server and in tests). */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer)
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('')
}
