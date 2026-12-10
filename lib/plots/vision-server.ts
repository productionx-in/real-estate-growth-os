// lib/plots/vision-server.ts — Rio Vision Extract, server only. For a request the free engine cannot trace (a scanned
// PDF page, or a PNG/JPG). The plot OUTLINES are found deterministically on the picture's own pixels (lib/plots/cells.ts),
// so they sit exactly on the drawn borders, never overlap and never drift. Gemini (GEMINI_API_KEY, model from
// REGROW_MODEL_GEMINI[_VISION]) is only asked to READ plot numbers, tile by tile (lib/plots/vision.ts), and to point at
// non-plot areas. The result is saved as a DRAFT version; staff check it, the workspace owner or admin approves it.
// Nothing is linked, approved or published here. The key is read from the environment and never logged or returned.
import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import { LIMITS } from '@/lib/plots/files'
import { DrawingError } from '@/lib/plots/trace/drawing'
import { renderRaster, type RenderedPage } from '@/lib/plots/trace/render'
import { blockTiles, cleanLayout, groupBlocks } from '@/lib/plots/layout'
import { detectCells, estimateSkew, plotBlockBox, recropCells, type CellResult } from '@/lib/plots/cells'
import { warpQuad, warpSize, type Quad } from '@/lib/plots/warp'
import { cleanMeasure, scaleFromDimensions } from '@/lib/plots/measure'
import { MAP_REQUEST_BUCKET, getMapRequest, persistDraft, type EngineReport } from '@/lib/plots/map-requests'
import { PRE_PROMPT, PRE_SCHEMA, TILE_SCHEMA, VISION_TILE_EDGE, assignLabels, chooseOrder, mapRead, parsePreAnswer, parseTileAnswer, tileGrid, tilePrompt, tilesFor, visionConfig, type DocStyle, type RawRead, type Tile } from '@/lib/plots/vision'

type Db = SupabaseClient
type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

export interface CropBox { x: number; y: number; w: number; h: number }
/** Staff's crop as fractions of the picture, or null when it is missing or unusable. */
export function parseCrop(raw: unknown): CropBox | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  let o: unknown
  try { o = JSON.parse(raw) } catch { return null }
  const c = o as Partial<CropBox>
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  if (!ok(c?.x) || !ok(c.y) || !ok(c.w) || !ok(c.h)) return null
  const x = Math.min(Math.max(c.x, 0), 1), y = Math.min(Math.max(c.y, 0), 1)
  const w = Math.min(c.w, 1 - x), h = Math.min(c.h, 1 - y)
  const r = (v: number) => Math.round(v * 1e6) / 1e6
  return w >= 0.1 && h >= 0.1 ? { x: r(x), y: r(y), w: r(w), h: r(h) } : null
}

/** Crop a PNG to a box of fractions, snapped to whole pixels. Returns the pixels and the box those pixels really are. */
async function cropPixels(png: Uint8Array, W: number, H: number, box: CropBox): Promise<{ png: Uint8Array; box: CropBox; width: number; height: number }> {
  const left = Math.min(W - 1, Math.max(0, Math.floor(box.x * W))), top = Math.min(H - 1, Math.max(0, Math.floor(box.y * H)))
  const width = Math.max(1, Math.min(W - left, Math.round(box.w * W))), height = Math.max(1, Math.min(H - top, Math.round(box.h * H)))
  const out = await sharp(png).extract({ left, top, width, height }).png({ compressionLevel: 9 }).toBuffer()
  return { png: new Uint8Array(out), box: { x: left / W, y: top / H, w: width / W, h: height / H }, width, height }
}

/** Straighten a picture so the staff's four parcel corners become an upright rectangle (perspective / keystone correction). */
async function warpPicture(png: Uint8Array, q: Quad): Promise<{ png: Uint8Array; width: number; height: number }> {
  const { data, info } = await sharp(png, { limitInputPixels: 20_000 * 20_000 }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const size = warpSize(q, info.width, info.height)
  const out = warpQuad({ data, width: info.width, height: info.height, channels: 3 }, q, size)
  const buf = await sharp(Buffer.from(out.data), { raw: { width: out.width, height: out.height, channels: 3 } }).png({ compressionLevel: 9 }).toBuffer()
  return { png: new Uint8Array(buf), width: out.width, height: out.height }
}

/** Turn a picture whose lines run at a slight angle (a tilted scan or photo) square again. Returns the angle it was turned by
 *  (0 when it was already straight or the angle is too small or too large to trust). */
async function deskew(rendered: RenderedPage): Promise<{ rendered: RenderedPage; deg: number }> {
  const small = await sharp(rendered.page).resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const deg = estimateSkew({ data: small.data, width: small.info.width, height: small.info.height, channels: 3 })
  if (Math.abs(deg) < 0.4 || Math.abs(deg) > 7.9) return { rendered, deg: 0 }
  const turned = await sharp(rendered.page).rotate(-deg, { background: '#ffffff' }).png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true })
  const thumb = await sharp(turned.data).resize({ width: LIMITS.thumbLongEdge, height: LIMITS.thumbLongEdge, fit: 'inside' }).png().toBuffer()
  return { rendered: { page: new Uint8Array(turned.data), thumb: new Uint8Array(thumb), width: turned.info.width, height: turned.info.height }, deg }
}

/** One tile read: the picture's tile in, plot numbers (and non-plot spots) out. `fetchImpl` is injectable for tests. */
export async function askGemini(cfg: { key: string; model: string }, jpeg: Uint8Array, fetchImpl: typeof fetch = fetch, timeoutMs = 45_000, prompt: string = tilePrompt(null), schema: unknown = TILE_SCHEMA): Promise<{ text: string | null; refused: boolean }> {
  const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'image/jpeg', data: Buffer.from(jpeg).toString('base64') } }, { text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0, maxOutputTokens: 12000 },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`gemini ${res.status}`)
  const data = await res.json() as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[] }
  const c = data.candidates?.[0]
  const text = c?.content?.parts?.map((p) => p.text ?? '').join('') ?? ''
  if (!text || c?.finishReason === 'SAFETY') return { text: null, refused: true }
  return { text, refused: false }
}

/** Read every tile (three at a time, one retry each, an overall deadline). A failed tile just contributes nothing. */
/** The pre-pass: one look at the whole cropped parcel to learn how this document draws and numbers its plots. Never fatal. */
async function readStyle(cfg: { key: string; model: string }, page: Uint8Array, fetchImpl?: typeof fetch): Promise<DocStyle | null> {
  try {
    const jpeg = new Uint8Array(await sharp(page).resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer())
    const a = await askGemini(cfg, jpeg, fetchImpl, 30_000, PRE_PROMPT, PRE_SCHEMA)
    return a.text ? parsePreAnswer(a.text) : null
  } catch { return null }
}

async function readTiles(cfg: { key: string; model: string }, page: Uint8Array, tiles: Tile[], style: DocStyle | null, fetchImpl?: typeof fetch, deadlineMs = 100_000) {
  const meta = await sharp(page).metadata()
  const W = meta.width!, H = meta.height!
  const reads: RawRead[] = []
  const prompt = tilePrompt(style)
  let failed = 0
  const t0 = Date.now()
  let next = 0
  const one = async (t: Tile) => {
    const left = Math.min(W - 1, Math.floor(t.x * W)), top = Math.min(H - 1, Math.floor(t.y * H))
    const width = Math.max(1, Math.min(W - left, Math.round(t.w * W))), height = Math.max(1, Math.min(H - top, Math.round(t.h * H)))
    // The tile's exact fractions (after rounding to whole pixels), so the answer maps back without drift.
    const exact: Tile = { x: left / W, y: top / H, w: width / W, h: height / H }
    const jpeg = new Uint8Array(await sharp(page).extract({ left, top, width, height }).resize({ width: VISION_TILE_EDGE, height: VISION_TILE_EDGE, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer())
    for (let attempt = 0; attempt < 2; attempt++) {
      if (Date.now() - t0 > deadlineMs) break
      try {
        const a = await askGemini(cfg, jpeg, fetchImpl, Math.max(5_000, Math.min(45_000, deadlineMs - (Date.now() - t0))), prompt)
        const parsed = a.text ? parseTileAnswer(a.text, exact) : null
        if (parsed) { reads.push(parsed); return }
      } catch { /* retry once */ }
    }
    failed += 1
  }
  const worker = async () => { while (next < tiles.length) { const t = tiles[next++]; await one(t) } }
  await Promise.all(Array.from({ length: Math.min(3, tiles.length) }, worker))
  return { reads, failed }
}

/** `image` is the page the browser rendered, already cropped (a PDF page); for a PNG/JPG request it is omitted and the stored file is used (cropped here to `crop`). */
export async function runVisionExtract(db: Db, args: { id: string; staffUserId: string; image?: Uint8Array | null; page?: number | null; crop?: CropBox | null; /** Staff's four parcel corners (TL, TR, BR, BL fractions): the picture is straightened to them first. Takes the place of `crop`. */ quad?: Quad | null; /** 'layout' stops after the clean outline layout (no AI, no key needed); default reads the numbers too. */ phase?: 'layout' | 'numbers'; env?: Record<string, string | undefined>; fetchImpl?: typeof fetch }):
  Promise<{ ok: true; versionId: string; report: EngineReport } | Fail> {
  const layoutOnly = args.phase === 'layout'
  const cfg = visionConfig(args.env)
  if (!cfg && !layoutOnly) return fail(503, 'Vision Extract is not switched on. It needs GEMINI_API_KEY and REGROW_MODEL_GEMINI in the hosting settings.')
  const r = await getMapRequest(db, args.id)
  if (!r) return fail(404, 'Request not found.')
  if (r.status !== 'pending_review' && r.status !== 'processing') return fail(409, 'Only a new request, or one in progress, can be run.')
  if (!r.storage_path) return fail(410, 'The file is no longer stored.')
  let source: Uint8Array
  let staffCropped = false
  if (r.file_kind === 'png' || r.file_kind === 'jpeg') {
    const { data: blob } = await db.storage.from(MAP_REQUEST_BUCKET).download(r.storage_path)
    if (!blob) return fail(500, 'The file could not be opened.')
    source = new Uint8Array(await blob.arrayBuffer())
    if (args.quad) {
      try {
        const base = await sharp(source, { limitInputPixels: 20_000 * 20_000 }).rotate().png().toBuffer()
        source = (await warpPicture(new Uint8Array(base), args.quad)).png; staffCropped = true
      } catch { return fail(422, 'The picture could not be straightened. Check the four corners and try again.') }
    } else if (args.crop) {
      try {
        const base = await sharp(source, { limitInputPixels: 20_000 * 20_000 }).rotate().png().toBuffer({ resolveWithObject: true })
        const c = await cropPixels(new Uint8Array(base.data), base.info.width, base.info.height, args.crop)
        source = c.png; staffCropped = true
      } catch { return fail(422, 'The picture could not be cropped. Check the crop box and try again.') }
    }
  } else if (r.file_kind === 'pdf') {
    if (!args.image?.length) return fail(400, 'A PDF page must be rendered in the browser and sent with the request.')
    if (args.image.length > 4 * 1024 * 1024) return fail(413, 'The rendered page is too large. Try again.')
    source = args.image // the browser already applied the crop (or sent the whole page when corners are set)
    staffCropped = !!args.crop
    if (args.quad) {
      try { source = (await warpPicture(source, args.quad)).png; staffCropped = true } catch { return fail(422, 'The page could not be straightened. Check the four corners and try again.') }
    }
  } else return fail(422, 'Vision Extract reads pictures and scanned PDFs. Vector files (DXF, SVG, a vector PDF) use Rio Auto-Extract Plots.')

  // 1. The picture the outlines will sit on, and the cells drawn on it.
  let rendered: RenderedPage, found: CellResult
  let style: DocStyle | null = null
  let skewDeg = 0
  try {
    rendered = await renderRaster(source)
    // A tilted scan or photo (when no corners were set): turn it square so plot edges run straight, before anything is traced.
    if (!args.quad) { const d = await deskew(rendered); rendered = d.rendered; skewDeg = d.deg }
    const raw = await sharp(rendered.page).resize({ width: 3600, height: 3600, fit: 'inside', withoutEnlargement: true }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    style = cfg ? await readStyle(cfg, rendered.page, args.fetchImpl) : null
    found = detectCells({ data: raw.data, width: raw.info.width, height: raw.info.height, channels: 3 }, { pad: 8, ...(style?.borderRgb ? { lineRgb: style.borderRgb } : {}), ...(style?.nonPlot.length ? { nonPlot: style.nonPlot } : {}) })
  } catch (e) {
    return fail(422, e instanceof DrawingError ? e.message : 'The picture could not be read. Ask the client for a PNG or JPG export.')
  }
  if (found.plots.length < 5) return fail(422, 'Rio could not find closed plot outlines on this picture (the lines may be broken or too faint). Set the layout crop box tighter, or draw the plots by hand in the editor.')

  // 2. No staff crop: trim to the block of plots (excludes the title block and margins) so shapes and picture stay one grid.
  let cropped: 'staff' | 'auto' | 'none' = staffCropped ? 'staff' : 'none'
  if (!staffCropped) {
    const box = plotBlockBox(found.plots)
    if (box) {
      try {
        const c = await cropPixels(rendered.page, rendered.width, rendered.height, box)
        const thumb = await sharp(c.png).resize({ width: LIMITS.thumbLongEdge, height: LIMITS.thumbLongEdge, fit: 'inside' }).png().toBuffer()
        const plots = recropCells(found.plots, c.box)
        rendered = { page: c.png, thumb: new Uint8Array(thumb), width: c.width, height: c.height }
        found = { ...found, cells: recropCells(found.cells, c.box), plots, medianArea: found.medianArea / (c.box.w * c.box.h) }
        cropped = 'auto'
      } catch { /* keep the whole picture */ }
    }
  }
  if (rendered.page.length > LIMITS.renderMaxBytes) return fail(422, 'The picture is too large once converted.')

  // 2b. Clean the layout: exact rectangles, shared edges, no overlaps. Then group the plots into blocks.
  const cleaned = cleanLayout(found.plots)
  found = { ...found, plots: cleaned.plots, cells: found.cells.filter((c) => c.kind !== 'plot').concat(cleaned.plots) }
  const blocks = groupBlocks(cleaned.plots)
  const layout = { readBy: 'grid' as 'grid' | 'blocks', prep: { binarize: found.prep?.binarize ?? 'global', close: found.prep?.close ?? 0, skewDeg, perspective: !!args.quad }, textRemoved: found.textRemoved ?? 0, rectified: cleaned.report.rectified, snapped: cleaned.report.snapped, overlapDropped: cleaned.report.overlapDropped, blocks: blocks.sizes.length, blockSizes: blocks.sizes.slice(0, 60) }
  if (layoutOnly || !cfg) {
    const shapes = cleaned.plots.map((c, i) => ({ label: `Unnumbered ${i + 1}`, points: c.points }))
    const report: EngineReport = { source: r.file_kind, mode: 'vision', phase: 'layout', ranAt: new Date().toISOString(), ...(args.page ? { page: args.page } : {}), plots: shapes.length, numbered: 0, unnumbered: shapes.map((s) => s.label).slice(0, 100), duplicates: [], overlaps: [], closedOutlines: found.counts.plot, layout }
    return persistDraft(db, { r, staffUserId: args.staffUserId, rendered, shapes, report })
  }

  // 3. Read the numbers, tile by tile.
  // One tile per block of plots (numbers stay inside their block); an even grid only when the page has no clear blocks.
  const byBlock = blockTiles(cleaned.plots, blocks.block)
  const tiles = byBlock ?? tileGrid(tilesFor(found.plots.length))
  const { reads, failed } = await readTiles(cfg, rendered.page, tiles, style, args.fetchImpl)
  if (failed > tiles.length / 2 || !reads.length) return fail(502, 'The AI service could not be reached or refused the request. Try again in a minute, or draw the plot numbers by hand.')

  // 4. Numbers onto cells. The reading order of the AI's coordinates is checked against the real cells first, and a run where
  // hardly any number lands inside a plot is refused rather than saved as a page of "Unnumbered" shapes.
  const order = chooseOrder(found, reads)
  if (order.read >= 8 && order.rate < 0.25) return fail(422, `Rio found the plots but could not match the numbers it read to them (${Math.round(order.rate * 100)}% matched). Set the layout box around the plots only and try again, or number them by hand.`)
  const { shapes, report: vr, roads } = assignLabels(found, reads.map((r) => mapRead(r, order.swap)), { n: tiles.length, failed })
  if (!shapes.length) return fail(422, 'No usable plot outlines were found on this picture. Draw them by hand in the editor.')

  const report: EngineReport = {
    source: r.file_kind, mode: 'vision', ranAt: new Date().toISOString(), ...(args.page ? { page: args.page } : {}),
    plots: vr.plots, numbered: vr.numbered, unnumbered: vr.unnumbered.slice(0, 100), duplicates: vr.duplicates.slice(0, 100),
    overlaps: vr.overlaps, closedOutlines: vr.cells,
    vision: { model: cfg.model, cells: vr.cells, tiles: vr.tiles.n, tilesFailed: vr.tiles.failed, skippedByAi: vr.skippedByAi, unplaced: vr.unplaced, conflicts: vr.conflicts.slice(0, 50), cropped, read: vr.read, placed: vr.placed, swapped: order.swap, numbering: style?.numbering ?? null, style: style?.notes ?? '', zones: style ? style.nonPlot.map((n) => n.kind) : [] },
    visionDropped: vr.dropped, layout: { ...layout, readBy: byBlock ? 'blocks' as const : 'grid' as const },
  }
  // 5. Measurements: the scale the printed dimensions imply (only when enough plots agree), and the road widths read.
  const page = { width: rendered.width, height: rendered.height }
  const scale = scaleFromDimensions(shapes, page)
  const measure = cleanMeasure({ ...(scale && (scale.spread ?? 1) <= 0.08 ? { scale } : {}), roads }, page)
  report.measure = { withDims: shapes.filter((s) => s.attrs?.sidesFt).length, withArea: shapes.filter((s) => s.attrs?.areaSqft).length, withFacing: shapes.filter((s) => s.attrs?.facing).length, roads: roads.length, scale: measure.scale ? { source: 'dimensions', samples: measure.scale.samples ?? 0, spread: measure.scale.spread ?? 0 } : null }
  return persistDraft(db, { r, staffUserId: args.staffUserId, rendered, shapes: shapes.map((s) => ({ label: s.label, points: s.points, attrs: s.attrs })), report, measure })
}
