// lib/plots/masterplan.ts — the clean masterplan base layer (Rio universal P3): a tidy top view drawn from the plot
// outlines alone, to sit behind the live plot colours in place of a scanned or photographed drawing.
//   * the site: the plots' convex hull grown by a road's width, in road grey, inside a boundary line on land green;
//   * plots: neutral fill with thin lot lines (the viewer colours them by status and prints the numbers on top);
//   * road widths read by Rio (P2), a north arrow and, when the map has a scale, a scale bar.
// No font text: serverless image renderers often have no fonts, so numbers are drawn with vector strokes. Pure and
// deterministic (same input → same SVG); rendered to PNG on the server (lib/plots/studio-server.ts).
import type { Pt } from '@/lib/plots/geometry'
import type { MapScale, RoadLabel } from '@/lib/plots/measure'

export const MASTERPLAN_COLOURS = {
  land: '#e9efe1', boundary: '#7f8f71', road: '#d3d6d9', plot: '#fbf8f1', lot: '#8b959c', ink: '#3d464d', roadInk: '#5b646b',
} as const
export const MASTERPLAN_MIN_PLOTS = 3

export interface MasterplanInput {
  width: number
  height: number
  plots: { label: string; points: Pt[] }[]
  roads?: RoadLabel[]
  scale?: MapScale | null
}

const f1 = (n: number) => Math.round(n * 10) / 10
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0 }

/** Convex hull (monotone chain), counter-clockwise, no repeated end point. */
export function convexHull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (p.length < 3) return p
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower: Pt[] = [], upper: Pt[] = []
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q) }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q) }
  return lower.slice(0, -1).concat(upper.slice(0, -1))
}

// ---- Vector digits (seven segments in a 1 × 2 box) ------------------------------------------------------------------
const SEG: Record<string, [number, number, number, number]> = {
  a: [0, 0, 1, 0], b: [1, 0, 1, 1], c: [1, 1, 1, 2], d: [0, 2, 1, 2], e: [0, 1, 0, 2], f: [0, 0, 0, 1], g: [0, 1, 1, 1],
}
const DIGIT: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg',
}
/** Stroke paths for a short number like "30'" (digits, '.', and the feet mark), `h` px tall, centred on (cx, cy). */
export function strokeText(text: string, cx: number, cy: number, h: number): string {
  const w = h / 2, gap = h * 0.28
  const glyphs = [...text].filter((ch) => DIGIT[ch] || ch === "'" || ch === '.')
  const adv = (ch: string) => (ch === "'" || ch === '.' ? gap * 0.9 : w + gap)
  const total = glyphs.reduce((s, ch) => s + adv(ch), 0) - gap
  let x = cx - total / 2
  const y = cy - h / 2, d: string[] = []
  for (const ch of glyphs) {
    if (ch === "'") d.push(`M${f1(x)} ${f1(y)}L${f1(x)} ${f1(y + h * 0.32)}`)
    else if (ch === '.') d.push(`M${f1(x)} ${f1(y + h)}L${f1(x)} ${f1(y + h - 0.01)}`)
    else for (const s of DIGIT[ch]) { const [x1, y1, x2, y2] = SEG[s]; d.push(`M${f1(x + x1 * w)} ${f1(y + (y1 * h) / 2)}L${f1(x + x2 * w)} ${f1(y + (y2 * h) / 2)}`) }
    x += adv(ch)
  }
  return d.join('')
}

const NICE = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000]
/** A round scale-bar length in feet about `targetPx` long, with its length in pixels. */
export function scaleBar(scale: MapScale, targetPx: number): { feet: number; px: number } {
  const want = targetPx * scale.ftPerPx
  const feet = NICE.reduce((best, n) => (Math.abs(n - want) < Math.abs(best - want) ? n : best), NICE[0])
  return { feet, px: feet / scale.ftPerPx }
}

/** The masterplan as an SVG document the size of the page (pixels). Null when there are too few plots to draw a site. */
export function masterplanSvg(input: MasterplanInput): string | null {
  const { width: W, height: H } = input
  const plots = input.plots.filter((p) => p.points.length >= 3)
  if (plots.length < MASTERPLAN_MIN_PLOTS || !(W > 0 && H > 0)) return null
  const px = (p: Pt): Pt => [p[0] * W, p[1] * H]
  const shapes = plots.map((p) => p.points.map(px))
  // A road is about as wide as a typical plot's short side.
  const shortSides = shapes.map((s) => {
    const xs = s.map((q) => q[0]), ys = s.map((q) => q[1])
    return Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  })
  const road = Math.max(4, median(shortSides) * 0.6)
  const hull = convexHull(shapes.flat())
  const poly = (s: Pt[]) => s.map((q) => `${f1(q[0])},${f1(q[1])}`).join(' ')
  const unit = Math.max(1, Math.min(W, H) / 1000)
  const C = MASTERPLAN_COLOURS
  const out: string[] = []
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`)
  out.push(`<rect width="${W}" height="${H}" fill="${C.land}"/>`)
  // Site boundary, then the road ground inside it (the hull grown by one road width, round corners).
  out.push(`<polygon points="${poly(hull)}" fill="${C.boundary}" stroke="${C.boundary}" stroke-width="${f1(road * 2 + unit * 3)}" stroke-linejoin="round"/>`)
  out.push(`<polygon points="${poly(hull)}" fill="${C.road}" stroke="${C.road}" stroke-width="${f1(road * 2)}" stroke-linejoin="round"/>`)
  // Plots with thin lot lines.
  out.push(`<g fill="${C.plot}" stroke="${C.lot}" stroke-width="${f1(unit * 1.2)}" stroke-linejoin="round">`)
  for (const s of shapes) out.push(`<polygon points="${poly(s)}"/>`)
  out.push('</g>')
  // Road widths where Rio read them.
  const roads = (input.roads ?? []).slice(0, 400)
  if (roads.length) {
    const h = Math.max(6, Math.min(road * 0.55, 40 * unit))
    out.push(`<g fill="none" stroke="${C.roadInk}" stroke-width="${f1(Math.max(1, h / 9))}" stroke-linecap="round">`)
    for (const r of roads) out.push(`<path d="${strokeText(`${Math.round(r.widthFt)}'`, r.at[0] * W, r.at[1] * H, h)}"/>`)
    out.push('</g>')
  }
  // North arrow (top right).
  const n = 28 * unit, nx = W - 40 * unit, ny = 64 * unit
  out.push(`<g stroke="${C.ink}" stroke-width="${f1(unit * 1.5)}" stroke-linejoin="round"><polygon points="${f1(nx)},${f1(ny - n)} ${f1(nx + n * 0.38)},${f1(ny + n * 0.6)} ${f1(nx)},${f1(ny + n * 0.32)}" fill="${C.ink}"/><polygon points="${f1(nx)},${f1(ny - n)} ${f1(nx - n * 0.38)},${f1(ny + n * 0.6)} ${f1(nx)},${f1(ny + n * 0.32)}" fill="${C.land}"/>`)
  // "N" in strokes above the arrow.
  const nh = n * 0.5, nt = ny - n - nh * 0.9
  out.push(`<path fill="none" stroke-linecap="round" d="M${f1(nx - nh * 0.3)} ${f1(nt + nh / 2)}L${f1(nx - nh * 0.3)} ${f1(nt - nh / 2)}L${f1(nx + nh * 0.3)} ${f1(nt + nh / 2)}L${f1(nx + nh * 0.3)} ${f1(nt - nh / 2)}"/></g>`)
  // Scale bar (bottom left), only with a known scale.
  if (input.scale) {
    const sb = scaleBar(input.scale, W * 0.15)
    if (sb.px >= 20 * unit && sb.px <= W * 0.5) {
      const x0 = 30 * unit, y0 = H - 30 * unit, t = 6 * unit
      out.push(`<g stroke="${C.ink}" stroke-width="${f1(unit * 1.5)}"><rect x="${f1(x0)}" y="${f1(y0 - t)}" width="${f1(sb.px / 2)}" height="${f1(t)}" fill="${C.ink}"/><rect x="${f1(x0 + sb.px / 2)}" y="${f1(y0 - t)}" width="${f1(sb.px / 2)}" height="${f1(t)}" fill="${C.land}"/>`)
      out.push(`<path fill="none" stroke-linecap="round" d="${strokeText(`${sb.feet}'`, x0 + sb.px / 2, y0 - t - 14 * unit, 14 * unit)}"/></g>`)
    }
  }
  out.push('</svg>')
  return out.join('')
}
