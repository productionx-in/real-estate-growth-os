'use client'
// components/platform/MapRequestActions.tsx — staff steps on one map set-up request (POST
// /api/admin/plot-map-requests/[id]): run Rio's background engine (PDF: optionally on a chosen page), continue a
// draft after the workspace asked for changes, send the preview, take it back, or return the request with a reason.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Eye, Loader2, Play, RotateCcw, Send, Undo2 } from 'lucide-react'
import { Alert, Button, Field, Select, Textarea } from '@/components/ui'

type Action = 'run' | 'vision' | 'resume' | 'send' | 'recall' | 'reject'

export function MapRequestActions({ requestId, status, kind, hasDraft, pages, fileUrl, visionOn }: {
  requestId: string; status: string; kind: string; hasDraft: boolean; pages: { page: number; closed: number }[] | null
  /** A short-lived link to the file (PDF only: the browser draws the page for Vision Extract). */
  fileUrl?: string | null
  /** GEMINI_API_KEY and a model are set on the server. */
  visionOn?: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState<Action | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [page, setPage] = useState('')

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

  async function vision() {
    setBusy('vision'); setError(null); setDone(null)
    try {
      const form = new FormData()
      if (kind === 'pdf') {
        if (!fileUrl) { setError('The file link has expired. Reload the page and try again.'); return }
        const { openPdf, renderPageJpeg } = await import('@/lib/plots/browser-render')
        const doc = await openPdf(fileUrl)
        try { form.append('image', await renderPageJpeg(doc, visionPage), 'page.jpg') } finally { await doc.destroy() }
        form.append('page', String(visionPage))
      }
      const res = await fetch(`/api/admin/plot-map-requests/${requestId}/vision`, { method: 'POST', body: form })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not read the picture.'); return }
      setDone(`The AI proposed ${out.report?.vision?.found ?? out.report?.plots ?? 0} outlines; ${out.report?.plots ?? 0} kept. Check every one in the editor before sending the draft.`)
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
          <Button variant={kind === 'pdf' || !hasDraft ? 'primary' : 'secondary'} onClick={vision} disabled={!!busy || !visionOn}
            title={visionOn ? 'Sends the picture to Google Gemini to find plot outlines and numbers. The result is a draft to check.' : 'Needs GEMINI_API_KEY and REGROW_MODEL_GEMINI in the hosting settings.'}>
            {busy === 'vision' ? <Loader2 className="animate-spin" aria-hidden /> : <Eye aria-hidden />} Run Rio Vision Extract (AI)
          </Button>
        )}
        {status === 'pending_review' && hasDraft && (
          <Button variant="secondary" onClick={() => act('resume')} disabled={!!busy}>{spin('resume') ?? <RotateCcw aria-hidden />} Continue the current draft</Button>
        )}
        {status === 'processing' && hasDraft && (
          <Button onClick={() => act('send')} disabled={!!busy}>{spin('send') ?? <Send aria-hidden />} Send Draft to Client for Approval</Button>
        )}
        {wantsVision && !visionOn && <p className="text-[12px] text-muted">Vision Extract is off until the AI key and model are set in the hosting settings.</p>}
      {wantsVision && visionOn && <p className="text-[12px] text-muted">The picture is sent to Google Gemini. The AI’s outlines are rough: check, fix and number every plot in the editor, then send the draft. The workspace still approves it.</p>}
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
