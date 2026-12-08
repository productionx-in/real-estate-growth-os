// lib/plots/trace/render.ts — draws a vector layout as the version's page image (server only, sharp/librsvg). The
// SVG is built here from numbers only (nothing from the uploaded file is copied as markup), at a long edge of
// 4096 px, with a 512 px thumbnail. Text is not drawn: the map shows plot numbers itself, and a server has no
// reliable fonts. Raster sources (PNG/JPG) are normalised: EXIF rotation applied, at most 4096 px, PNG.
import sharp from 'sharp'
import { LIMITS } from '@/lib/plots/files'
import { DrawingError, type Drawing } from '@/lib/plots/trace/drawing'
import type { TraceResult } from '@/lib/plots/trace/trace'

export interface RenderedPage { page: Uint8Array; thumb: Uint8Array; width: number; height: number }

export function pixelSize(page: { width: number; height: number }, longEdge: number = LIMITS.renderLongEdge) {
  const s = longEdge / Math.max(page.width, page.height)
  const width = Math.max(1, Math.round(page.width * s)), height = Math.max(1, Math.round(page.height * s))
  if (Math.min(width, height) < LIMITS.renderMinEdge) throw new DrawingError('The drawing is too narrow to show as a map. Crop it to the layout and export again.')
  return { width, height }
}

/** The SVG markup (exported for tests): white page, every line of the drawing, plots slightly heavier. */
export function layoutSvg(d: Drawing, t: TraceResult, size: { width: number; height: number }): string {
  const f = (v: number) => (Math.round(v * 10) / 10).toString()
  const toPath = (pts: [number, number][], closed: boolean) =>
    'M' + pts.map(([x, y]) => `${f(x * size.width)} ${f(y * size.height)}`).join('L') + (closed ? 'Z' : '')
  const bg: string[] = []
  let chars = 0
  for (const p of d.paths) {
    const s = toPath(p.pts.map(t.norm), p.closed)
    chars += s.length
    if (chars > 40_000_000) break
    bg.push(s)
  }
  const plots = t.shapes.map((s) => toPath(s.points, true))
  const sw = Math.max(1, size.width / 3000)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="0 0 ${size.width} ${size.height}">`
    + `<rect width="100%" height="100%" fill="#ffffff"/>`
    + `<path d="${bg.join('')}" fill="none" stroke="#6b7280" stroke-width="${f(sw)}" stroke-linejoin="round"/>`
    + `<path d="${plots.join('')}" fill="none" stroke="#111827" stroke-width="${f(sw * 1.6)}" stroke-linejoin="round"/>`
    + `</svg>`
}

export async function renderTrace(d: Drawing, t: TraceResult): Promise<RenderedPage> {
  const size = pixelSize(t.page)
  const svg = Buffer.from(layoutSvg(d, t, size))
  const page = await sharp(svg, { limitInputPixels: 8192 * 8192 }).png({ compressionLevel: 9, palette: true }).toBuffer()
  const thumb = await sharp(page).resize({ width: LIMITS.thumbLongEdge, height: LIMITS.thumbLongEdge, fit: 'inside' }).png().toBuffer()
  if (page.length > LIMITS.renderMaxBytes) throw new DrawingError('The rendered map is too large. Turn off hatching and detail layers, then export again.')
  return { page: new Uint8Array(page), thumb: new Uint8Array(thumb), ...size }
}

/** A PNG/JPG layout as a page image (no tracing: staff draw on it). */
export async function renderRaster(bytes: Uint8Array): Promise<RenderedPage> {
  const img = sharp(bytes, { limitInputPixels: 20_000 * 20_000 }).rotate()
  const meta = await img.metadata()
  if (!meta.width || !meta.height) throw new DrawingError('The image could not be read. Ask for a PNG or JPG export.')
  const page = await img.resize({ width: LIMITS.renderLongEdge, height: LIMITS.renderLongEdge, fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true })
  const { width, height } = page.info
  if (Math.min(width, height) < LIMITS.renderMinEdge) throw new DrawingError(`The image is too small to draw on (at least ${LIMITS.renderMinEdge} px on each side).`)
  if (page.data.length > LIMITS.renderMaxBytes) throw new DrawingError('The image is too large once converted. Ask for a smaller export.')
  const thumb = await sharp(page.data).resize({ width: LIMITS.thumbLongEdge, height: LIMITS.thumbLongEdge, fit: 'inside' }).png().toBuffer()
  return { page: new Uint8Array(page.data), thumb: new Uint8Array(thumb), width, height }
}
