// lib/import/project-pdf.ts — opens an uploaded PDF on the server with PDF.js (parsing only: no rendering, no scripts,
// no fonts), checks the 10-page limit and pulls out its text as lines, for the local reader (lib/import/project-local.ts)
// and to tell a text PDF from a scanned one. Server only.
import { IMPORT_LIMITS, tooManyPagesMessage } from '@/lib/import/project-files'

export type PdfText = { ok: true; pages: number; lines: string[]; scanned: boolean } | { ok: false; error: string; tooManyPages?: number }

export async function readPdfText(bytes: Uint8Array): Promise<PdfText> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.mjs')])
  ;(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker
  let doc
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise
  } catch (e) {
    if ((e as { name?: string })?.name === 'PasswordException') return { ok: false, error: 'The PDF is password-protected. Upload a copy without a password.' }
    return { ok: false, error: 'The file is not a readable PDF. Export it again, or upload the price list as Excel or CSV.' }
  }
  try {
    if (doc.numPages < 1) return { ok: false, error: 'The PDF has no pages.' }
    if (doc.numPages > IMPORT_LIMITS.pdfPages) return { ok: false, error: tooManyPagesMessage(doc.numPages), tooManyPages: doc.numPages }
    const lines: string[] = []
    let chars = 0
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      // Group text pieces into lines by their vertical position, then left to right; wide gaps become " | " so
      // table columns stay apart.
      const rows = new Map<number, { x: number; w: number; s: string }[]>()
      for (const it of content.items as { str?: string; transform?: number[]; width?: number }[]) {
        if (!it.str || !it.transform) continue
        const y = Math.round(it.transform[5] / 3) * 3
        const r = rows.get(y) ?? []
        r.push({ x: it.transform[4], w: it.width ?? 0, s: it.str })
        rows.set(y, r)
      }
      for (const y of [...rows.keys()].sort((a, b) => b - a)) {
        const parts = rows.get(y)!.sort((a, b) => a.x - b.x)
        // PDF.js fills a gap with a whitespace item as wide as the gap, so those only mean "a space here" and the
        // gap is measured between pieces of real text.
        let line = '', end = -Infinity, space = false
        for (const p of parts) {
          if (!p.s.trim()) { space = true; continue }
          line += line === '' ? p.s : (p.x - end > 12 ? ' | ' : (p.x - end > 1 || space ? ' ' : '')) + p.s
          end = p.x + p.w; space = false
        }
        const t = line.replace(/\s+/g, ' ').trim()
        if (t) { lines.push(t); chars += t.length }
      }
      page.cleanup()
    }
    return { ok: true, pages: doc.numPages, lines, scanned: chars < 40 * doc.numPages }
  } catch {
    return { ok: false, error: 'A page of this PDF could not be read.' }
  } finally {
    await doc.destroy()
  }
}
