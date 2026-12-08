// lib/plots/trace/drawing.ts — the common shape of a vector layout once a DXF, vector PDF or SVG has been read:
// paths (closed or open) and text pieces in the file's own units. Pure; shared by the readers and the tracer.

export type XY = [number, number]
export interface DrawingPath { pts: XY[]; closed: boolean; /** A plot number the file itself gives the shape (SVG id / layer name). */ name?: string }
export interface DrawingText { x: number; y: number; text: string; h: number }
export interface Drawing {
  paths: DrawingPath[]
  texts: DrawingText[]
  /** True when y grows upwards (CAD, PDF); false when it grows downwards (SVG). */
  yUp: boolean
}

/** Hard limits so one hostile or huge file cannot exhaust the server. */
export const DRAWING_LIMITS = { paths: 60_000, points: 1_500_000, texts: 30_000, textChars: 60 } as const

export class DrawingError extends Error {}

/** Collects paths and texts while enforcing the limits. */
export class DrawingBuilder {
  paths: DrawingPath[] = []
  texts: DrawingText[] = []
  private points = 0
  constructor(private yUp: boolean) {}
  path(pts: XY[], closed: boolean, name?: string) {
    const clean: XY[] = []
    for (const p of pts) {
      if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return
      const last = clean[clean.length - 1]
      if (!last || Math.abs(last[0] - p[0]) > 1e-9 || Math.abs(last[1] - p[1]) > 1e-9) clean.push([p[0], p[1]])
    }
    // A path drawn back to its start is closed, whatever the file's flag says.
    if (clean.length > 3) {
      const a = clean[0], b = clean[clean.length - 1]
      const span = Math.max(1e-9, ...clean.map((q) => Math.max(Math.abs(q[0] - a[0]), Math.abs(q[1] - a[1]))))
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= span * 1e-6) { clean.pop(); closed = true }
    }
    if (clean.length < 2) return
    if (this.paths.length >= DRAWING_LIMITS.paths) throw new DrawingError('The drawing has too many lines. Turn off hatching, dimensions and furniture layers, then export again.')
    this.points += clean.length
    if (this.points > DRAWING_LIMITS.points) throw new DrawingError('The drawing is too detailed. Turn off hatching, dimensions and furniture layers, then export again.')
    this.paths.push({ pts: clean, closed: closed && clean.length >= 3, ...(name ? { name } : {}) })
  }
  text(x: number, y: number, raw: string, h: number) {
    const text = raw.replace(/\s+/g, ' ').trim().slice(0, DRAWING_LIMITS.textChars)
    if (!text || !Number.isFinite(x) || !Number.isFinite(y)) return
    if (this.texts.length >= DRAWING_LIMITS.texts) return
    this.texts.push({ x, y, text, h: Number.isFinite(h) && h > 0 ? h : 0 })
  }
  done(): Drawing { return { paths: this.paths, texts: this.texts, yUp: this.yUp } }
}

/** An affine matrix [a, b, c, d, e, f] (PDF / SVG convention): x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = [number, number, number, number, number, number]
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
]
export const apply = (m: Matrix, x: number, y: number): XY => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

/** Points along a cubic Bézier (excluding the start). */
export function cubic(p0: XY, p1: XY, p2: XY, p3: XY, steps = 8): XY[] {
  const out: XY[] = []
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, u = 1 - t
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ])
  }
  return out
}
