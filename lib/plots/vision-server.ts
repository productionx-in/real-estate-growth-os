// lib/plots/vision-server.ts — Rio Vision Extract (AI), server only. Staff press a button on a map request that the
// free engine cannot trace (a scanned PDF page, or a PNG/JPG). The picture is sent to Gemini (GEMINI_API_KEY, model
// from REGROW_MODEL_GEMINI[_VISION]); its answer is checked by lib/plots/vision.ts and saved as a new DRAFT version
// with the outlines. Staff review and adjust it in the editor, then send it to the workspace, whose owner or admin
// approves it. Nothing is linked, approved or published here. The key is read from the environment and never logged
// or returned; an error from Google is shortened and carries no key.
import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import { LIMITS } from '@/lib/plots/files'
import { DrawingError } from '@/lib/plots/trace/drawing'
import { renderRaster } from '@/lib/plots/trace/render'
import { MAP_REQUEST_BUCKET, getMapRequest, persistDraft, type EngineReport } from '@/lib/plots/map-requests'
import { VISION_LONG_EDGE, VISION_PROMPT, VISION_SCHEMA, parseVisionAnswer, visionConfig, visionShapes } from '@/lib/plots/vision'

type Db = SupabaseClient
type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

/** One Gemini call: the picture in, plots out as text. `fetchImpl` is injectable for tests. */
export async function askGemini(cfg: { key: string; model: string }, jpeg: Uint8Array, fetchImpl: typeof fetch = fetch): Promise<{ text: string | null; refused: boolean }> {
  const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'image/jpeg', data: Buffer.from(jpeg).toString('base64') } }, { text: VISION_PROMPT }] }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: VISION_SCHEMA, temperature: 0, maxOutputTokens: 30000 },
    }),
    signal: AbortSignal.timeout(100_000),
  })
  if (!res.ok) throw new Error(`gemini ${res.status}`)
  const data = await res.json() as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[] }
  const c = data.candidates?.[0]
  const text = c?.content?.parts?.map((p) => p.text ?? '').join('') ?? ''
  if (!text || c?.finishReason === 'SAFETY') return { text: null, refused: true }
  return { text, refused: false }
}

/** `image` is the page the browser rendered (a PDF page); for a PNG/JPG request it is omitted and the stored file is used. */
export async function runVisionExtract(db: Db, args: { id: string; staffUserId: string; image?: Uint8Array | null; page?: number | null; env?: Record<string, string | undefined>; fetchImpl?: typeof fetch }):
  Promise<{ ok: true; versionId: string; report: EngineReport } | Fail> {
  const cfg = visionConfig(args.env)
  if (!cfg) return fail(503, 'Vision Extract is not switched on. It needs GEMINI_API_KEY and REGROW_MODEL_GEMINI in the hosting settings.')
  const r = await getMapRequest(db, args.id)
  if (!r) return fail(404, 'Request not found.')
  if (r.status !== 'pending_review' && r.status !== 'processing') return fail(409, 'Only a new request, or one in progress, can be run.')
  if (!r.storage_path) return fail(410, 'The file is no longer stored.')
  let source: Uint8Array
  if (r.file_kind === 'png' || r.file_kind === 'jpeg') {
    const { data: blob } = await db.storage.from(MAP_REQUEST_BUCKET).download(r.storage_path)
    if (!blob) return fail(500, 'The file could not be opened.')
    source = new Uint8Array(await blob.arrayBuffer())
  } else if (r.file_kind === 'pdf') {
    if (!args.image?.length) return fail(400, 'A PDF page must be rendered in the browser and sent with the request.')
    if (args.image.length > 4 * 1024 * 1024) return fail(413, 'The rendered page is too large. Try again.')
    source = args.image
  } else return fail(422, 'Vision Extract reads pictures and scanned PDFs. Vector files (DXF, SVG, a vector PDF) use Rio Auto-Extract Plots.')

  let rendered, jpeg: Uint8Array
  try {
    rendered = await renderRaster(source) // the picture the outlines will sit on (PNG, at most 4096 px)
    jpeg = new Uint8Array(await sharp(rendered.page).resize({ width: VISION_LONG_EDGE, height: VISION_LONG_EDGE, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer())
  } catch (e) {
    return fail(422, e instanceof DrawingError ? e.message : 'The picture could not be read. Ask the client for a PNG or JPG export.')
  }
  if (jpeg.length > 6 * 1024 * 1024) return fail(422, 'The picture is too large to send. Crop it to the layout and try again.')

  let answer
  try { answer = await askGemini(cfg, jpeg, args.fetchImpl) } catch { return fail(502, 'The AI service could not be reached or refused the request. Try again in a minute, or draw the plots by hand.') }
  if (answer.refused || !answer.text) return fail(422, 'The AI did not return any plots for this picture. Draw them by hand in the editor.')
  const raw = parseVisionAnswer(answer.text)
  if (!raw) return fail(422, 'The AI’s answer could not be used (it may have been cut off: the layout may have too many plots for one pass). Crop it to one phase and try again, or draw by hand.')
  const { shapes, report: vr } = visionShapes(raw)
  if (!shapes.length) return fail(422, 'The AI found no usable plot outlines on this picture. Draw them by hand in the editor.')

  const report: EngineReport = {
    source: r.file_kind, mode: 'vision', ranAt: new Date().toISOString(), ...(args.page ? { page: args.page } : {}),
    plots: vr.plots, numbered: vr.numbered, unnumbered: vr.unnumbered.slice(0, 100), duplicates: vr.duplicates.slice(0, 100),
    overlaps: vr.overlaps, closedOutlines: vr.found, vision: { model: cfg.model, found: vr.found }, visionDropped: vr.dropped,
  }
  if (rendered.page.length > LIMITS.renderMaxBytes) return fail(422, 'The picture is too large once converted.')
  return persistDraft(db, { r, staffUserId: args.staffUserId, rendered, shapes: shapes.map((s) => ({ label: s.label, points: s.points })), report })
}
