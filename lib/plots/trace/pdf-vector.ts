// lib/plots/trace/pdf-vector.ts — reads the vector drawing of a PDF layout (as exported from AutoCAD, Revit or
// Illustrator) with PDF.js on the server: the path operators of each page (with the transformation in force) and the
// page's text, in PDF points. Parsing only — no rendering, no scripts, no fonts. A scanned PDF has no paths, so it is
// reported as such (staff then draw by hand on an image). Server only.
import { DrawingBuilder, DrawingError, IDENTITY, apply, cubic, multiply, type Drawing, type Matrix, type XY } from '@/lib/plots/trace/drawing'

export const PDF_TRACE_LIMITS = { bytes: 25 * 1024 * 1024, pages: 20 } as const

// PDF.js operator codes (pdfjs-dist 4.x, OPS). Kept here so the reader does not depend on the module's shape.
const OP = {
  save: 10, restore: 11, transform: 12, moveTo: 13, lineTo: 14, curveTo: 15, curveTo2: 16, curveTo3: 17, closePath: 18, rectangle: 19,
  stroke: 20, closeStroke: 21, fill: 22, eoFill: 23, fillStroke: 24, eoFillStroke: 25, closeFillStroke: 26, closeEOFillStroke: 27, endPath: 28,
  paintFormXObjectBegin: 74, paintFormXObjectEnd: 75, constructPath: 91,
} as const
const PAINT = new Set<number>([OP.stroke, OP.closeStroke, OP.fill, OP.eoFill, OP.fillStroke, OP.eoFillStroke, OP.closeFillStroke, OP.closeEOFillStroke])
const CLOSING_PAINT = new Set<number>([OP.closeStroke, OP.closeFillStroke, OP.closeEOFillStroke])
const FILLS = new Set<number>([OP.fill, OP.eoFill, OP.fillStroke, OP.eoFillStroke, OP.closeFillStroke, OP.closeEOFillStroke])

export interface PdfPageDrawing { page: number; width: number; height: number; drawing: Drawing; closed: number }

/** Turns one page's operator list into paths (page space, y up). Exported for tests. */
export function pathsFromOperators(fnArray: number[], argsArray: unknown[], out: DrawingBuilder) {
  let ctm: Matrix = IDENTITY
  const stack: Matrix[] = []
  let pending: { pts: XY[]; closed: boolean }[] = []
  let cur: { pts: XY[]; closed: boolean } | null = null
  let last: XY = [0, 0], start: XY = [0, 0]
  const begin = (x: number, y: number) => {
    if (cur && cur.pts.length) pending.push(cur)
    start = [x, y]; last = [x, y]
    cur = { pts: [apply(ctm, x, y)], closed: false }
  }
  const to = (x: number, y: number) => { if (!cur) begin(last[0], last[1]); cur!.pts.push(apply(ctm, x, y)); last = [x, y] }
  const close = () => { if (cur) { cur.closed = true; last = start } }

  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i]
    const args = argsArray[i] as unknown[] | null
    if (fn === OP.save) { stack.push(ctm); continue }
    if (fn === OP.restore) { ctm = stack.pop() ?? IDENTITY; continue }
    if (fn === OP.transform && args) { ctm = multiply(ctm, args.map(Number) as Matrix); continue }
    if (fn === OP.paintFormXObjectBegin) {
      stack.push(ctm)
      const m = args?.[0] as number[] | null | undefined
      if (Array.isArray(m) && m.length === 6) ctm = multiply(ctm, m.map(Number) as Matrix)
      continue
    }
    if (fn === OP.paintFormXObjectEnd) { ctm = stack.pop() ?? IDENTITY; continue }
    if (fn === OP.constructPath && args) {
      const ops = args[0] as number[], a = args[1] as number[]
      let j = 0
      for (const o of ops) {
        switch (o | 0) {
          case OP.moveTo: begin(a[j], a[j + 1]); j += 2; break
          case OP.lineTo: to(a[j], a[j + 1]); j += 2; break
          case OP.curveTo: {
            const s = last
            for (const p of cubic(s, [a[j], a[j + 1]], [a[j + 2], a[j + 3]], [a[j + 4], a[j + 5]])) to(p[0], p[1])
            j += 6; break
          }
          case OP.curveTo2: { // first control point = current point
            const s = last
            for (const p of cubic(s, s, [a[j], a[j + 1]], [a[j + 2], a[j + 3]])) to(p[0], p[1])
            j += 4; break
          }
          case OP.curveTo3: { // second control point = end point
            const s = last
            for (const p of cubic(s, [a[j], a[j + 1]], [a[j + 2], a[j + 3]], [a[j + 2], a[j + 3]])) to(p[0], p[1])
            j += 4; break
          }
          case OP.closePath: close(); break
          case OP.rectangle: {
            const x = a[j], y = a[j + 1], w = a[j + 2], h = a[j + 3]
            begin(x, y); to(x + w, y); to(x + w, y + h); to(x, y + h); close()
            j += 4; break
          }
          default: break
        }
      }
      continue
    }
    if (PAINT.has(fn)) {
      const c = cur as { pts: XY[]; closed: boolean } | null // assigned in the closures above
      if (c && c.pts.length) pending.push(c)
      if (CLOSING_PAINT.has(fn) && pending.length) pending[pending.length - 1].closed = true
      // A filled shape is an area, even when the file never closed it explicitly.
      for (const p of pending) out.path(p.pts, p.closed || (FILLS.has(fn) && p.pts.length >= 3))
      pending = []; cur = null
      continue
    }
    if (fn === OP.endPath) { pending = []; cur = null } // clipping paths are not drawn
  }
}

interface TextItem { str?: string; transform?: number[]; width?: number; height?: number }

/** Text pieces of a page, with pieces on the same baseline that touch joined ("1" "2" "A" → "12A"). Exported for tests. */
export function joinTextItems(items: TextItem[]): { x: number; y: number; text: string; h: number; w: number }[] {
  const pieces = items
    .filter((it) => it.str && it.str.trim() && it.transform)
    .map((it) => {
      const t = it.transform!
      const h = Math.abs(it.height ?? 0) || Math.hypot(t[2], t[3]) || 1
      return { x: t[4], y: t[5], w: Math.abs(it.width ?? 0), h, s: it.str!.trim() }
    })
    .sort((a, b) => (Math.abs(a.y - b.y) > a.h * 0.3 ? b.y - a.y : a.x - b.x))
  const out: { x: number; y: number; text: string; h: number; w: number }[] = []
  for (const p of pieces) {
    const prev = out[out.length - 1]
    if (prev && Math.abs(prev.y - p.y) <= Math.min(prev.h, p.h) * 0.3 && p.x - (prev.x + prev.w) <= Math.max(prev.h, p.h) * 0.25 && p.x >= prev.x) {
      prev.text += p.s; prev.w = p.x + p.w - prev.x; prev.h = Math.max(prev.h, p.h)
    } else out.push({ x: p.x, y: p.y, text: p.s, h: p.h, w: p.w })
  }
  return out
}

/** Reads every page (up to 20); the tracer uses the page with the most closed outlines unless one is chosen. */
export async function readPdfVectors(bytes: Uint8Array): Promise<PdfPageDrawing[]> {
  if (bytes.length > PDF_TRACE_LIMITS.bytes) throw new DrawingError('The PDF is larger than 25 MB.')
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.mjs')])
  ;(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker
  let doc
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise
  } catch (e) {
    if ((e as { name?: string })?.name === 'PasswordException') throw new DrawingError('The PDF is password-protected. Ask the client for a copy without a password.')
    throw new DrawingError('The file is not a readable PDF.')
  }
  try {
    if (doc.numPages > PDF_TRACE_LIMITS.pages) throw new DrawingError(`The PDF has ${doc.numPages} pages; send only the layout pages (up to ${PDF_TRACE_LIMITS.pages}).`)
    const pages: PdfPageDrawing[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const [x0, y0, x1, y1] = page.view
      const ops = await page.getOperatorList()
      const out = new DrawingBuilder(true)
      pathsFromOperators(ops.fnArray, ops.argsArray, out)
      const text = await page.getTextContent()
      for (const t of joinTextItems(text.items as TextItem[])) out.text(t.x + t.w / 2, t.y + t.h / 2, t.text, t.h)
      const drawing = rotateDrawing(out.done(), ((page.rotate % 360) + 360) % 360)
      const turned = page.rotate % 180 !== 0
      pages.push({ page: n, width: Math.abs(turned ? y1 - y0 : x1 - x0), height: Math.abs(turned ? x1 - x0 : y1 - y0), drawing, closed: drawing.paths.filter((p) => p.closed).length })
      page.cleanup()
    }
    return pages
  } finally {
    await doc.destroy()
  }
}

/** A page with /Rotate is shown turned clockwise; turn its drawing the same way (y up). */
export function rotateDrawing(d: Drawing, deg: number): Drawing {
  if (deg !== 90 && deg !== 180 && deg !== 270) return d
  const r = (p: XY): XY => (deg === 90 ? [p[1], -p[0]] : deg === 180 ? [-p[0], -p[1]] : [-p[1], p[0]])
  return {
    ...d,
    paths: d.paths.map((p) => ({ ...p, pts: p.pts.map(r) })),
    texts: d.texts.map((t) => { const [x, y] = r([t.x, t.y]); return { ...t, x, y } }),
  }
}
