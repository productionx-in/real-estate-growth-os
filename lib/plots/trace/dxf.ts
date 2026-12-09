// lib/plots/trace/dxf.ts — reads an ASCII DXF (AutoCAD's exchange format) into plain paths and texts. Hand-written:
// only the ENTITIES section is read, and only LWPOLYLINE / POLYLINE+VERTEX (closed or open, arcs approximated from
// bulges), LINE, TEXT, MTEXT and ATTRIB. Blocks, hatches, images, xrefs and every other entity are ignored, so nothing
// in a file can make the server fetch or run anything. Binary DXF is refused. Pure.
import { DrawingBuilder, DrawingError, type Drawing, type XY } from '@/lib/plots/trace/drawing'

export const DXF_MAX_BYTES = 25 * 1024 * 1024

/** Looks like an ASCII DXF: the first group is "0 / SECTION" (allowing a leading comment, 999). */
export function looksLikeDxf(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 512))
  if (head.startsWith('AutoCAD Binary DXF')) return false
  return /^\s*(?:999\s*\r?\n[^\n]*\r?\n\s*)?0\s*\r?\n\s*SECTION\s*\r?\n/.test(head)
}

/** Points along a bulged segment (DXF arcs in polylines), excluding the start. */
export function bulgeArc(p1: XY, p2: XY, bulge: number): XY[] {
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-9) return [p2]
  const dx = p2[0] - p1[0], dy = p2[1] - p1[1], d = Math.hypot(dx, dy)
  if (d < 1e-12) return [p2]
  const theta = 4 * Math.atan(bulge)
  const h = (d / 2) / Math.tan(theta / 2)
  const c: XY = [(p1[0] + p2[0]) / 2 - (dy / d) * h, (p1[1] + p2[1]) / 2 + (dx / d) * h]
  const r = Math.hypot(p1[0] - c[0], p1[1] - c[1])
  const a1 = Math.atan2(p1[1] - c[1], p1[0] - c[0])
  const n = Math.max(2, Math.min(32, Math.ceil(Math.abs(theta) / (Math.PI / 12))))
  const out: XY[] = []
  for (let i = 1; i < n; i++) { const a = a1 + (theta * i) / n; out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]) }
  out.push(p2)
  return out
}

/** MTEXT and TEXT carry formatting codes: \P (new paragraph), {\fArial;…}, \H2.5;, %%d, \U+0041 … → plain text. */
export function plainDxfText(s: string): string {
  return s
    .replace(/\\U\+([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\[PpNn~]/g, ' ')
    .replace(/\\S([^;]*);/g, (_, f: string) => f.replace(/[\^#/]/g, '/'))
    .replace(/\\[A-Za-z][^;\\{}]*;/g, '')
    .replace(/\\[LlOoKk]/g, '')
    .replace(/%%[dDpPcC]/g, '')
    .replace(/%%[uUoO]/g, '')
    .replace(/[{}]/g, '')
    .replace(/\\\\/g, '\\')
    .replace(/\s+/g, ' ')
    .trim()
}

type Group = [number, string]

function* groups(text: string): Generator<Group> {
  const lines = text.split(/\r?\n/)
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim())
    if (!Number.isInteger(code)) throw new DrawingError('The DXF file is damaged (a group code is not a number). Export it again as ASCII DXF.')
    yield [code, lines[i + 1]]
  }
}

/** Approximate centre of a text from its insertion point, so it can be matched to the plot it sits in. */
function textCentre(kind: 'TEXT' | 'MTEXT', g: Map<number, string[]>, text: string): XY {
  const num = (c: number, d = 0) => { const v = Number(g.get(c)?.[0]); return Number.isFinite(v) ? v : d }
  const h = num(40, 1)
  const w = Math.max(1, text.length) * h * 0.6
  if (kind === 'TEXT') {
    const hz = num(72), vt = num(73)
    // With any alignment set, the second point (11/21) is the alignment point.
    if ((hz !== 0 || vt !== 0) && g.has(11)) {
      const x = num(11), y = num(21)
      const cx = hz === 0 ? x + w / 2 : hz === 2 ? x - w / 2 : x // 1 centre, 4 middle, 3/5 aligned/fit ≈ centre
      const cy = vt === 3 ? y - h / 2 : vt === 1 || vt === 0 ? y + h / 2 : y
      return [cx, cy]
    }
    return [num(10) + w / 2, num(20) + h / 2]
  }
  // MTEXT: 71 attachment 1..9 = top/middle/bottom × left/centre/right.
  const at = num(71, 1), x = num(10), y = num(20)
  const col = (at - 1) % 3, row = Math.floor((at - 1) / 3)
  return [col === 0 ? x + w / 2 : col === 2 ? x - w / 2 : x, row === 0 ? y - h / 2 : row === 2 ? y + h / 2 : y]
}

export function parseDxf(bytes: Uint8Array): Drawing {
  if (bytes.length > DXF_MAX_BYTES) throw new DrawingError('The DXF file is larger than 25 MB. Turn off hatching and unused layers, then export again.')
  if (!looksLikeDxf(bytes)) throw new DrawingError('This is not an ASCII DXF file. In AutoCAD use Save As → DXF (ASCII), or export the layout as a PDF.')
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes)
  const out = new DrawingBuilder(true)

  let section: string | null = null
  let expectSectionName = false
  // The entity being read: its type and its groups (codes may repeat, e.g. vertices).
  let ent: { type: string; codes: Group[] } | null = null
  // An open POLYLINE collects VERTEX entities until SEQEND.
  let poly: { closed: boolean; pts: XY[]; bulges: number[]; skip: boolean } | null = null

  const flushPoly = () => {
    if (!poly) return
    if (!poly.skip) out.path(withBulges(poly.pts, poly.bulges, poly.closed), poly.closed)
    poly = null
  }

  const finish = () => {
    if (!ent) return
    const { type, codes } = ent
    ent = null
    const g = new Map<number, string[]>()
    for (const [c, v] of codes) g.set(c, [...(g.get(c) ?? []), v])
    const num = (c: number, d = 0) => { const v = Number(g.get(c)?.[0]); return Number.isFinite(v) ? v : d }
    switch (type) {
      case 'LWPOLYLINE': {
        // Vertices come as 10/20 pairs in order; a 42 (bulge) belongs to the vertex before it.
        const pts: XY[] = [], bulges: number[] = []
        let x: number | null = null
        for (const [c, v] of codes) {
          if (c === 10) { x = Number(v); continue }
          if (c === 20 && x !== null) { pts.push([x, Number(v)]); bulges.push(0); x = null; continue }
          if (c === 42 && bulges.length) bulges[bulges.length - 1] = Number(v)
        }
        const closed = (num(70) & 1) === 1
        out.path(withBulges(pts, bulges, closed), closed)
        break
      }
      case 'POLYLINE': {
        flushPoly()
        const flags = num(70)
        // 3D meshes and polyface meshes are not outlines.
        poly = { closed: (flags & 1) === 1, pts: [], bulges: [], skip: (flags & (16 | 64)) !== 0 }
        break
      }
      case 'VERTEX': {
        if (poly && (num(70) & 128) === 0) { poly.pts.push([num(10), num(20)]); poly.bulges.push(num(42)) }
        break
      }
      case 'SEQEND': flushPoly(); break
      case 'LINE': out.path([[num(10), num(20)], [num(11), num(21)]], false); break
      case 'TEXT': case 'ATTRIB': {
        const t = plainDxfText((g.get(1) ?? []).join(''))
        if (t) { const [x, y] = textCentre('TEXT', g, t); out.text(x, y, t, num(40, 1)) }
        break
      }
      case 'MTEXT': {
        // Long MTEXT is split: 3 (chunks) then 1 (the rest).
        const t = plainDxfText([...(g.get(3) ?? []), ...(g.get(1) ?? [])].join(''))
        if (t) { const [x, y] = textCentre('MTEXT', g, t); out.text(x, y, t, num(40, 1)) }
        break
      }
      default: break
    }
  }

  for (const [code, raw] of groups(text)) {
    const value = raw.trim()
    if (code === 0) {
      if (section === 'ENTITIES') finish()
      if (value === 'SECTION') { expectSectionName = true; continue }
      if (value === 'ENDSEC') { flushPoly(); section = null; continue }
      if (value === 'EOF') break
      if (section === 'ENTITIES') {
        if (poly && value !== 'VERTEX' && value !== 'SEQEND') flushPoly()
        ent = { type: value, codes: [] }
      }
      continue
    }
    if (expectSectionName && code === 2) { section = value; expectSectionName = false; continue }
    // Text values keep their spaces; everything else is trimmed.
    if (ent) ent.codes.push([code, code === 1 || code === 3 ? raw.replace(/\r$/, '') : value])
  }
  finish(); flushPoly()
  const d = out.done()
  if (!d.paths.length) throw new DrawingError('No lines were found in the DXF. Make sure the layout is in model space and not an embedded image or block reference only.')
  return d
}

function withBulges(pts: XY[], bulges: number[], closed: boolean): XY[] {
  if (!pts.length) return pts
  const out: XY[] = [pts[0]]
  const n = closed ? pts.length : pts.length - 1
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length]
    const seg = bulgeArc(a, b, bulges[i] ?? 0)
    if (closed && i === n - 1) seg.pop() // back at the start
    out.push(...seg)
  }
  return out
}
