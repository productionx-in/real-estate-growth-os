'use client'
// components/plots/MapSetupRequest.tsx — on a project's plot map page (owners, admins, managers): send the layout file
// to Production X for a managed set-up, follow the request, and — when the preview arrives — check it, confirm the
// suggested plot ↔ unit links and "Approve & Go Live" (owners and admins), or ask for changes. Nothing goes live,
// and no unit is linked, until the approver says so. Inventory, prices and bookings are never changed.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Loader2, Send, Upload, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { Alert, Badge, Button, Field, Textarea } from '@/components/ui'
import { TracePreview } from '@/components/plots/TracePreview'
import type { MapPreview } from '@/lib/plots/map-requests'

const ACCEPT = '.dxf,.pdf,.svg,.png,.jpg,.jpeg'
const MAX_BYTES = 25 * 1024 * 1024

export interface OpenMapRequest {
  id: string; status: 'pending_review' | 'processing' | 'preview_sent'; statusLabel: string; fileName: string
  note: string | null; staffMessage: string | null; clientMessage: string | null; createdAt: string
}
export interface ClosedMapRequest { status: 'live' | 'rejected' | 'cancelled'; staffMessage: string | null; closedAt: string | null; fileName: string }

const day = (iso: string | null) => iso ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(iso)) : ''

export function MapSetupRequest({ orgId, projectId, canApprove, open, last, preview }: {
  orgId: string; projectId: string; canApprove: boolean; open: OpenMapRequest | null; last: ClosedMapRequest | null; preview: MapPreview | null
}) {
  const router = useRouter()
  const [file, setFile] = useState<File | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [changes, setChanges] = useState('')
  const [asking, setAsking] = useState(false)
  const [skip, setSkip] = useState<Set<string>>(new Set())

  async function post(url: string, body: unknown) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const out = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(out.error ?? 'Could not save. Please try again.')
    return out
  }

  async function send() {
    if (!file) return
    if (file.size > MAX_BYTES) { setError('The file is larger than 25 MB. Turn off hatching and unused layers, then export again.'); return }
    setBusy('send'); setError(null); setDone(null)
    try {
      const ticket = await post('/api/plot-maps/requests', { action: 'start', orgId, projectId })
      const { error: upErr } = await createClient().storage.from('plot-map-requests').uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: 'application/octet-stream' })
      if (upErr) throw new Error('The upload did not finish. Check your connection and try again.')
      await post('/api/plot-maps/requests', { action: 'submit', orgId, projectId, path: ticket.path, fileName: file.name, note: note.trim() || null })
      setFile(null); setNote(''); setDone('Sent. Production X will prepare your map and send you a preview to approve.')
      router.refresh()
    } catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }

  async function act(action: 'cancel' | 'changes' | 'go_live') {
    if (!open) return
    if (action === 'cancel' && !window.confirm('Cancel this map request? The file you sent is deleted.')) return
    setBusy(action); setError(null); setDone(null)
    try {
      const links = action === 'go_live' && preview ? preview.suggestions.filter((s) => !skip.has(s.shapeId)).map((s) => ({ shapeId: s.shapeId, unitId: s.unitId })) : undefined
      const out = await post(`/api/plot-maps/requests/${open.id}`, { orgId, action, ...(action === 'changes' ? { note: changes.trim() } : {}), ...(links ? { links } : {}) })
      if (action === 'go_live') setDone(`Your map is live${out.linked ? `, with ${out.linked} plots linked to their units` : ''}.`)
      if (action === 'changes') { setChanges(''); setAsking(false); setDone('Sent back to Production X with your notes.') }
      router.refresh()
    } catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }

  const spin = (k: string) => busy === k ? <Loader2 className="animate-spin" aria-hidden /> : null

  return (
    <section aria-label="Managed map set-up" className="surface-raised space-y-3 rounded-2xl border border-default bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-foreground">Set up by Production X</h2>
        {open && <Badge tone={open.status === 'preview_sent' ? 'brand' : 'info'}>{open.statusLabel}</Badge>}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {done && <Alert tone="success">{done}</Alert>}

      {!open && (
        <>
          <p className="text-[13px] text-muted">
            Send your layout file — DXF works best, or a PDF / SVG exported from the drawing, or a clear PNG / JPG. Production X traces
            every plot and its number and sends you a preview. You confirm which plot is which unit and approve it to go live.
            Your inventory, prices and bookings are never changed.
          </p>
          {last?.status === 'rejected' && last.staffMessage && <Alert tone="warning">Your last request ({last.fileName}) was returned on {day(last.closedAt)}: {last.staffMessage}</Alert>}
          <Field label="Layout file" hint="DXF, PDF, SVG, PNG or JPG — up to 25 MB.">
            <input type="file" accept={ACCEPT} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null) }}
              className="block w-full text-[13px] text-foreground file:mr-3 file:min-h-9 file:rounded-lg file:border-0 file:bg-surface-hover file:px-3 file:text-[13px] file:font-medium file:text-foreground" />
          </Field>
          <Field label="Note for Production X (optional)" hint="For example which page has the layout, or which phase to map.">
            <Textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <Button onClick={send} disabled={!file || !!busy}>{spin('send') ?? <Upload aria-hidden />} Send to Production X</Button>
        </>
      )}

      {open && open.status !== 'preview_sent' && (
        <div className="space-y-2 text-[13px]">
          <p className="text-muted">
            {open.status === 'pending_review' ? 'Production X has your file and will start shortly.' : 'Production X is tracing your plots and checking every number.'}
            {' '}You will be notified when the preview is ready. Sent {day(open.createdAt)} · {open.fileName}
          </p>
          {open.clientMessage && <p><span className="text-muted">Your requested changes:</span> {open.clientMessage}</p>}
          <Button variant="ghost" onClick={() => act('cancel')} disabled={!!busy}>{spin('cancel') ?? <X aria-hidden />} Cancel request</Button>
        </div>
      )}

      {open?.status === 'preview_sent' && (
        <div className="space-y-3">
          {open.staffMessage && <p className="text-[13px]"><span className="text-muted">From Production X:</span> {open.staffMessage}</p>}
          {preview?.imageUrl ? (
            <TracePreview imageUrl={preview.imageUrl} width={preview.width} height={preview.height}
              shapes={preview.shapes.map((s) => ({ label: s.label, points: s.points, linked: s.linked, flagged: preview.flagged.some((f) => s.label === f || s.label.startsWith(`${f} (`)) }))}
              caption={`${preview.shapes.length} plots · ${preview.suggestions.length} match a unit by number`} />
          ) : <Alert tone="info">The preview image could not be loaded. Reload the page.</Alert>}
          {preview && preview.flagged.length > 0 && <Alert tone="warning">Check these plots: {preview.flagged.join(', ')}. Ask for changes if a number is wrong.</Alert>}
          {preview && preview.suggestions.length > 0 && (
            <details className="rounded-xl border border-default p-3 text-[13px]" open={preview.suggestions.length <= 30}>
              <summary className="cursor-pointer font-medium">Plot ↔ unit links to confirm ({preview.suggestions.length - skip.size} of {preview.suggestions.length} ticked)</summary>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                {preview.suggestions.map((s) => (
                  <li key={s.shapeId}>
                    <label className="flex min-h-9 items-center gap-2">
                      <input type="checkbox" className="size-4" checked={!skip.has(s.shapeId)}
                        onChange={(e) => setSkip((prev) => { const n = new Set(prev); if (e.target.checked) n.delete(s.shapeId); else n.add(s.shapeId); return n })} />
                      Plot {s.label} → unit {s.unitNumber}
                    </label>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {preview && (preview.unmatchedPlots.length > 0 || preview.unitsWithoutPlot.length > 0) && (
            <p className="text-[12px] text-muted">
              {preview.unmatchedPlots.length > 0 && <>Plots with no unit of that number: {preview.unmatchedPlots.slice(0, 30).join(', ')}{preview.unmatchedPlots.length > 30 ? '…' : ''}. </>}
              {preview.unitsWithoutPlot.length > 0 && <>Units with no plot: {preview.unitsWithoutPlot.slice(0, 30).join(', ')}{preview.unitsWithoutPlot.length > 30 ? '…' : ''}. </>}
              You can link these later in the map editor.
            </p>
          )}
          {asking ? (
            <div className="space-y-2">
              <Field label="What should change?"><Textarea rows={3} maxLength={1000} value={changes} onChange={(e) => setChanges(e.target.value)} /></Field>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => act('changes')} disabled={!!busy || changes.trim().length < 3}>{spin('changes') ?? <Send aria-hidden />} Send to Production X</Button>
                <Button variant="ghost" onClick={() => setAsking(false)} disabled={!!busy}>Back</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {canApprove
                ? <Button onClick={() => act('go_live')} disabled={!!busy || !preview?.shapes.length}>{spin('go_live') ?? <CheckCircle2 aria-hidden />} Approve &amp; Go Live</Button>
                : <p className="self-center text-[12px] text-muted">An owner or admin approves the map to go live.</p>}
              <Button variant="secondary" onClick={() => setAsking(true)} disabled={!!busy}>Ask for changes</Button>
              <Button variant="ghost" onClick={() => act('cancel')} disabled={!!busy}>{spin('cancel') ?? <X aria-hidden />} Cancel request</Button>
            </div>
          )}
          <p className="text-[12px] text-muted">Approving publishes this version for your team (it replaces any published version of this map) and records it in your audit log.</p>
        </div>
      )}
    </section>
  )
}
