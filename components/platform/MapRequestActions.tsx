'use client'
// components/platform/MapRequestActions.tsx — staff steps on one map set-up request (POST
// /api/admin/plot-map-requests/[id]): run Rio's background engine (PDF: optionally on a chosen page), continue a
// draft after the workspace asked for changes, send the preview, take it back, or return the request with a reason.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Crop, Eye, Loader2, Play, RotateCcw, Send, Undo2 } from 'lucide-react'
import { Alert, Button, Field, Select, Textarea } from '@/components/ui'
import { CornerBox, CropBox, type CornerValue, type CropValue } from '@/components/platform/CropBox'

type Action = 'run' | 'vision' | 'resume' | 'send' | 'recall' | 'reject'

export function MapRequestActions({ requestId, status, kind, hasDraft, pages, fileUrl, visionOn }: {
  requestId: string; status: string; kind: string; hasDraft: boolean; pages: { page: number; closed: number }[] | null
  /** A short-lived link to the file (the browser draws a PDF page for Vision Extract and for the crop preview). */
  fileUrl?: string | null
  /** GEMINI_API_KEY and a model are set on the server. */
  visionOn?: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState<Action | 'crop' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [page, setPage] = useState('')
  const [boxValue, setBoxValue] = useState<CropValue | null>(null)
  const [cropSrc, setCropSrc] = useState<string | null>(null)
  const [cropOpen, setCropOpen] = useState(false)
  /** 'box' = a layout rectangle; 'corners' = four parcel corners to straighten a photo taken at an angle. */
  const [cropMode, setCropMode] = useState<'box' | 'corners'>('box')
  const [corners, setCorners] = useState<CornerValue | null>(null)
  const quad = cropMode === 'corners' ? corners : null
  /** The layout box the browser crops to (none when corners are set: the server straightens the whole page). */
  const crop = cropMode === 'box' ? boxValue : null

  async function act(action: Action) {
    setBusy(action); setError(null); setDone(null)
    try {
      const body = action === 'run' ? { action, page: page ? Number(page) : null } : { action, message: message.trim() || null }
      const res = await fetch(`/api/admin/plot-map-requests/${requestId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not save.'); return }
      if (action === 'run') setDone(out.report?.mode === 'image' ? 'The picture is ready to draw on.' : `Found ${out.report?.plots ?? 0} plots.`)
      setMessage(''); router.refresh()
    } catch { setError('Network error. Please try again.') } finally { setBusy(null) }
  }

  const canRun = status === 'pending_review' || status === 'processing'
  // The page Vision Extract reads: the chosen one, else the one with the most closed outlines (the engine's own rule).
  const bestPage = pages && pages.length ? [...pages].sort((x, y) => y.closed - x.closed || x.page - y.page)[0] : null
  const visionPage = page ? Number(page) : bestPage?.page ?? 1
  const pageClosed = pages?.find((p) => p.page === visionPage)?.closed ?? 0
  // Offered for pictures, and for a PDF page with nothing to trace (scanned or flattened). Vector files use the free engine.
  const wantsVision = canRun && (kind === 'png' || kind === 'jpeg' || (kind === 'pdf' && pageClosed < 3))

  /** The picture the crop box is drawn on: the file itself for a PNG/JPG, a browser-drawn preview for a PDF page. */
  async function openCrop() {
    setError(null)
    if (cropOpen) { setCropOpen(false); return }
    if (!fileUrl) { setError('The file link has expired. Reload the page and try again.'); return }
    try {
      if (kind === 'pdf') {
        setBusy('crop')
        const { openPdf, previewPage } = await import('@/lib/plots/browser-render')
        const doc = await openPdf(fileUrl)
        try { setCropSrc(await previewPage({ kind: 'pdf', doc }, visionPage, 0, 1400)) } finally { await doc.destroy() }
      } else setCropSrc(fileUrl)
      setCropOpen(true)
    } catch { setError('The page could not be drawn in this browser. Run without a crop; Rio will find the plots.') } finally { setBusy(null) }
  }

  async function vision(phase: 'layout' | 'numbers' = 'numbers') {
    setBusy('vision'); setError(null); setDone(null)
    try {
      const form = new FormData()
      if (kind === 'pdf') {
        if (!fileUrl) { setError('The file link has expired. Reload the page and try again.'); return }
        const { openPdf, renderPageJpeg } = await import('@/lib/plots/browser-render')
        const doc = await openPdf(fileUrl)
        try { form.append('image', await renderPageJpeg(doc, visionPage, crop), 'page.jpg') } finally { await doc.destroy() }
        form.append('page', String(visionPage))
      }
      if (quad) form.append('quad', JSON.stringify(quad))
      else if (crop) form.append('crop', JSON.stringify(crop))
      form.append('phase', phase)
      const res = await fetch(`/api/admin/plot-map-requests/${requestId}/vision`, { method: 'POST', body: form })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not read the picture.'); return }
      const L = out.report?.layout
      if (phase === 'layout') setDone(`Step 1 done: a clean layout of ${out.report?.plots ?? 0} plots in ${L?.blocks ?? 0} blocks (${L?.textRemoved ?? 0} pieces of printed text ignored, ${L?.overlapDropped ?? 0} overlaps removed). No numbers yet. Check the outlines in the editor, then run step 2 to read the numbers.`)
      else setDone(`Rio found ${out.report?.plots ?? 0} plots on the drawn lines (${out.report?.numbered ?? 0} numbered by the AI). Check the numbers in the editor before sending the draft.`)
      router.refresh()
    } catch { setError('The page could not be read in this browser. Try again, or draw the plots by hand.') } finally { setBusy(null) }
  }
  const spin = (a: Action) => busy === a ? <Loader2 className="animate-spin" aria-hidden /> : null
  return (
    <div className="space-y-3">
      {error && <Alert tone="danger">{error}</Alert>}
      {done && <Alert tone="success">{done}</Alert>}
      {canRun && kind === 'pdf' && pages && pages.length > 1 && (
        <Field label="PDF page" hint="Automatic uses the page with the most closed outlines (for Vision Extract too).">
          <Select value={page} onChange={(e) => setPage(e.target.value)}>
            <option value="">Automatic</option>
            {pages.map((p) => <option key={p.page} value={p.page}>Page {p.page} · {p.closed} closed outlines</option>)}
          </Select>
        </Field>
      )}
      {wantsVision && visionOn && (
        <div className="space-y-2 rounded-lg border border-default p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[13px] font-medium">Layout area (optional)</p>
              <p className="text-[12px] text-muted">{quad ? 'Straightening the picture to the four corners you set, then reading only inside them.' : crop ? `Reading only the box you drew (${Math.round(crop.w * 100)}% × ${Math.round(crop.h * 100)}% of the page).` : 'Without a box Rio finds the block of plots itself and leaves out the title block and margins.'}</p>
            </div>
            <Button variant="secondary" onClick={openCrop} disabled={!!busy}>{busy === 'crop' ? <Loader2 className="animate-spin" aria-hidden /> : <Crop aria-hidden />} {cropOpen ? 'Hide the plan' : quad || crop ? 'Change the area' : 'Set the layout area'}</Button>
          </div>
          {cropOpen && cropSrc && (
            <>
              <div role="radiogroup" aria-label="How to mark the layout" className="flex flex-wrap gap-2">
                <Button size="sm" variant={cropMode === 'box' ? 'primary' : 'secondary'} role="radio" aria-checked={cropMode === 'box'} onClick={() => setCropMode('box')}>Box (flat scan or PDF)</Button>
                <Button size="sm" variant={cropMode === 'corners' ? 'primary' : 'secondary'} role="radio" aria-checked={cropMode === 'corners'} onClick={() => setCropMode('corners')}>4 corners (straighten a photo)</Button>
              </div>
              {cropMode === 'box' ? <CropBox src={cropSrc} value={boxValue} onChange={setBoxValue} /> : <CornerBox src={cropSrc} value={corners} onChange={setCorners} />}
            </>
          )}
        </div>
      )}
      <Field label="Message to the workspace" hint="Shown with the preview, or as the reason when you return the request.">
        <Textarea rows={2} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        {canRun && (
          <Button variant={hasDraft ? 'secondary' : 'primary'} onClick={() => act('run')} disabled={!!busy}>
            {spin('run') ?? <Play aria-hidden />} {hasDraft ? 'Rio Auto-Extract again (new draft)' : 'Rio Auto-Extract Plots'}
          </Button>
        )}
        {wantsVision && (
          <Button variant={kind === 'pdf' || !hasDraft ? 'primary' : 'secondary'} onClick={() => vision('layout')} disabled={!!busy}
            title="Finds the drawn plots and cleans the layout: no text, no overlaps, grouped into blocks. No AI, no cost.">
            {busy === 'vision' ? <Loader2 className="animate-spin" aria-hidden /> : <Play aria-hidden />} Step 1: clean layout (no AI)
          </Button>
        )}
        {wantsVision && (
          <Button variant="secondary" onClick={() => vision('numbers')} disabled={!!busy || !visionOn}
            title={visionOn ? 'Reads the plot numbers with Google Gemini, block by block, onto the clean layout. The result is a draft to check.' : 'Needs GEMINI_API_KEY and REGROW_MODEL_GEMINI in the hosting settings.'}>
            {busy === 'vision' ? <Loader2 className="animate-spin" aria-hidden /> : <Eye aria-hidden />} Step 2: Run Rio Vision Extract (AI) to read numbers
          </Button>
        )}
        {status === 'pending_review' && hasDraft && (
          <Button variant="secondary" onClick={() => act('resume')} disabled={!!busy}>{spin('resume') ?? <RotateCcw aria-hidden />} Continue the current draft</Button>
        )}
        {status === 'processing' && hasDraft && (
          <Button onClick={() => act('send')} disabled={!!busy}>{spin('send') ?? <Send aria-hidden />} Send Draft to Client for Approval</Button>
        )}
        {wantsVision && !visionOn && <p className="text-[12px] text-muted">Vision Extract is off until the AI key and model are set in the hosting settings.</p>}
      {wantsVision && visionOn && <p className="text-[12px] text-muted">Plot outlines are taken from the drawn lines. Pieces of the picture are sent to Google Gemini only to read the plot numbers. Check the numbers in the editor, then send the draft. The workspace still approves it.</p>}
      {status === 'preview_sent' && (
          <Button variant="secondary" onClick={() => act('recall')} disabled={!!busy}>{spin('recall') ?? <RotateCcw aria-hidden />} Take the preview back</Button>
        )}
        <Button variant="ghost" onClick={() => act('reject')} disabled={!!busy || message.trim().length < 5} title={message.trim().length < 5 ? 'Write the reason first' : undefined}>
          {spin('reject') ?? <Undo2 aria-hidden />} Return to the workspace
        </Button>
      </div>
      {status === 'preview_sent' && <p className="text-[12px] text-muted">The preview is with the workspace. Their owner or admin approves it to go live, or asks for changes.</p>}
    </div>
  )
}
