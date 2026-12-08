// lib/plots/trace/svg-geom.ts — the geometry of a layout SVG as plain paths and texts, built on the existing
// sanitising parser (lib/plots/svg.ts: whitelisted shapes, validated numbers, path data and transforms). Path data is
// flattened (curves sampled, arcs approximated) and every transform applied. Pure.
import { parseLayoutSvg, LayoutError } from '@/lib/plots/svg'
import { DrawingBuilder, DrawingError, IDENTITY, apply, cubic, multiply, type Drawing, type Matrix, type XY } from '@/lib/plots/trace/drawing'

/** "translate(10 20) scale(2) rotate(30 5 5) matrix(…)" → one matrix (left to right, as SVG composes them). */
export function parseTransform(t: string | undefined): Matrix {
  let m: Matrix = IDENTITY
  if (!t) return m
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g
  for (let x = re.exec(t); x; x = re.exec(t)) {
    const v = x[2].trim().split(/[\s,]+/).filter(Boolean).map(Number)
    if (v.some((n) => !Number.isFinite(n))) continue
    let n: Matrix
    switch (x[1]) {
      case 'matrix': if (v.length !== 6) continue; n = v as Matrix; break
      case 'translate': n = [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0]; break
      case 'scale': n = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0]; break
      case 'rotate': {
        const a = ((v[0] ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
        const r: Matrix = [c, s, -s, c, 0, 0]
        n = v.length >= 3 ? multiply(multiply([1, 0, 0, 1, v[1], v[2]], r), [1, 0, 0, 1, -v[1], -v[2]]) : r
        break
      }
      case 'skewX': n = [1, 0, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 1, 0, 0]; break
      default: n = [1, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0]
    }
    m = multiply(m, n)
  }
  return m
}

/** SVG elliptical arc → points (endpoint parameterisation, SVG 1.1 F.6.5), excluding the start. */
function arcPoints(p0: XY, rx: number, ry: number, phiDeg: number, large: boolean, sweep: boolean, p1: XY): XY[] {
  if (!rx || !ry) return [p1]
  rx = Math.abs(rx); ry = Math.abs(ry)
  const phi = (phiDeg * Math.PI) / 180, cp = Math.cos(phi), sp = Math.sin(phi)
  const dx = (p0[0] - p1[0]) / 2, dy = (p0[1] - p1[1]) / 2
  const x1 = cp * dx + sp * dy, y1 = -sp * dx + cp * dy
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam) }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den))
  const cx1 = (k * rx * y1) / ry, cy1 = (-k * ry * x1) / rx
  const cx = cp * cx1 - sp * cy1 + (p0[0] + p1[0]) / 2, cy = sp * cx1 + cp * cy1 + (p0[1] + p1[1]) / 2
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry)
  let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry)
  if (!sweep && dt > 0) dt -= 2 * Math.PI
  if (sweep && dt < 0) dt += 2 * Math.PI
  const n = Math.max(2, Math.min(32, Math.ceil(Math.abs(dt) / (Math.PI / 12))))
  const out: XY[] = []
  for (let i = 1; i < n; i++) {
    const t = t1 + (dt * i) / n
    out.push([cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp])
  }
  out.push(p1)
  return out
}

/** Path data → subpaths (absolute coordinates, before any transform). */
export function flattenPath(d: string): { pts: XY[]; closed: boolean }[] {
  const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []
  const subs: { pts: XY[]; closed: boolean }[] = []
  let cur: { pts: XY[]; closed: boolean } | null = null
  let p: XY = [0, 0], start: XY = [0, 0], ctrl: XY | null = null, qctrl: XY | null = null
  let cmd = '', i = 0
  const num = () => Number(tokens[i++])
  const more = () => i < tokens.length && !/^[a-z]$/i.test(tokens[i])
  const push = (q: XY) => { if (!cur) { cur = { pts: [p], closed: false }; subs.push(cur) } cur.pts.push(q); p = q }
  while (i < tokens.length) {
    if (/^[a-z]$/i.test(tokens[i])) cmd = tokens[i++]
    else if (!cmd) break
    const rel = cmd === cmd.toLowerCase()
    const C = cmd.toUpperCase()
    const at = (x: number, y: number): XY => (rel ? [p[0] + x, p[1] + y] : [x, y])
    if (C === 'Z') { if (cur) { cur.closed = true; p = start; cur = null } ctrl = qctrl = null; continue }
    if (!more()) { if (C !== 'Z') break; continue }
    switch (C) {
      case 'M': { p = at(num(), num()); start = p; cur = { pts: [p], closed: false }; subs.push(cur); cmd = rel ? 'l' : 'L'; ctrl = qctrl = null; break }
      case 'L': push(at(num(), num())); ctrl = qctrl = null; break
      case 'H': { const x = num(); push([rel ? p[0] + x : x, p[1]]); ctrl = qctrl = null; break }
      case 'V': { const y = num(); push([p[0], rel ? p[1] + y : y]); ctrl = qctrl = null; break }
      case 'C': { const c1 = at(num(), num()), c2 = at(num(), num()), e = at(num(), num()); const s = p; for (const q of cubic(s, c1, c2, e)) push(q); ctrl = c2; qctrl = null; break }
      case 'S': { const c1: XY = ctrl ? [2 * p[0] - ctrl[0], 2 * p[1] - ctrl[1]] : p; const c2 = at(num(), num()), e = at(num(), num()); const s = p; for (const q of cubic(s, c1, c2, e)) push(q); ctrl = c2; qctrl = null; break }
      case 'Q': { const c = at(num(), num()), e = at(num(), num()); const s = p; for (const q of cubic(s, [s[0] + (2 / 3) * (c[0] - s[0]), s[1] + (2 / 3) * (c[1] - s[1])], [e[0] + (2 / 3) * (c[0] - e[0]), e[1] + (2 / 3) * (c[1] - e[1])], e)) push(q); qctrl = c; ctrl = null; break }
      case 'T': { const s = p; const c: XY = qctrl ? [2 * s[0] - qctrl[0], 2 * s[1] - qctrl[1]] : s; const e = at(num(), num()); for (const q of cubic(s, [s[0] + (2 / 3) * (c[0] - s[0]), s[1] + (2 / 3) * (c[1] - s[1])], [e[0] + (2 / 3) * (c[0] - e[0]), e[1] + (2 / 3) * (c[1] - e[1])], e)) push(q); qctrl = c; ctrl = null; break }
      case 'A': { const rx = num(), ry = num(), rot = num(), la = num(), sw = num(); const e = at(num(), num()); const s = p; for (const q of arcPoints(s, rx, ry, rot, !!la, !!sw, e)) push(q); ctrl = qctrl = null; break }
      default: i = tokens.length
    }
  }
  return subs.filter((s) => s.pts.length >= 2)
}

const n = (a: Record<string, string>, k: string, d = 0) => { const v = Number(a[k]); return Number.isFinite(v) ? v : d }

export function svgDrawing(svgText: string): Drawing {
  let parsed
  try { parsed = parseLayoutSvg(svgText) } catch (e) { throw new DrawingError(e instanceof LayoutError ? e.message : 'The SVG could not be read.') }
  const out = new DrawingBuilder(false)
  for (const s of parsed.shapes) {
    const m = parseTransform(s.transform)
    const T = (pts: XY[]) => pts.map((q) => apply(m, q[0], q[1]))
    const a = s.attrs
    switch (s.kind) {
      case 'rect': { const x = n(a, 'x'), y = n(a, 'y'), w = n(a, 'width'), h = n(a, 'height'); out.path(T([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]), true, s.key ?? undefined); break }
      case 'polygon': case 'polyline': {
        const v = (a.points ?? '').trim().split(/[\s,]+/).map(Number)
        const pts: XY[] = []
        for (let k = 0; k + 1 < v.length; k += 2) pts.push([v[k], v[k + 1]])
        out.path(T(pts), s.kind === 'polygon', s.key ?? undefined); break
      }
      case 'path': { const subs = flattenPath(a.d ?? ''); for (const sub of subs) out.path(T(sub.pts), sub.closed, subs.length === 1 ? s.key ?? undefined : undefined); break }
      case 'line': out.path(T([[n(a, 'x1'), n(a, 'y1')], [n(a, 'x2'), n(a, 'y2')]]), false); break
      default: break // circles and ellipses are symbols (trees, poles), not plots
    }
  }
  for (const l of parsed.labels) {
    const m = parseTransform(l.transform)
    const h = l.size ?? 10
    const [x, y] = apply(m, l.x + l.text.length * h * 0.3, l.y - h / 2)
    out.text(x, y, l.text, h)
  }
  return out.done()
}
