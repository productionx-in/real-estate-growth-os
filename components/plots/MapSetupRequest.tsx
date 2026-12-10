'use client'
// components/plots/MapSetupRequest.tsx — steps 1–3 of a project's plot map (owners, admins, managers):
//   1 Upload blueprint — one card: the file (DWG, DXF, PDF, SVG, PNG or JPG; 25 MB), which phase / tower / floors it
//     covers, a note, "Submit to RE Team". Sending it lets the RE team work on this request's draft (and only that).
//   2 RE team building — the status, and the file you sent to view or download.
//   3 Review & approve — the preview over your drawing (outlines can be hidden to compare), the suggested plot ↔ unit
//     links to confirm, plot sizes against your inventory, "Approve & Publish Live" (owners and admins) or "Request Changes" with a note.
// Nothing goes live, and no unit is linked, until the approver says so. Inventory, prices and bookings never change.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Download, Eye, EyeOff, Loader2, Send, Upload, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { Alert, Badge, Button, Field, Input, Textarea } from '@/components/ui'
import { TracePreview } from '@/components/plots/TracePreview'
import { PlotSizeCheck } from '@/components/plots/PlotSizeCheck'
import type { MapPreview } from '@/lib/plots/map-requests'

const ACCEPT = '.dwg,.dxf,.pdf,.svg,.png,.jpg,.jpeg'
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
  const [scope, setScope] = useState({ phaseName: '', towerName: '', floorInfo: '' })
  const [overlay, setOverlay] = useState(true)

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
      await post('/api/plot-maps/requests', {
        action: 'submit', orgId, projectId, path: ticket.path, fileName: file.name, note: note.trim() || null,
        phaseName: scope.phaseName.trim() || null, towerName: scope.towerName.trim() || null, floorInfo: scope.floorInfo.trim() || null,
      })
      setFile(null); setNote(''); setScope({ phaseName: '', towerName: '', floorInfo: '' })
      setDone('Sent to the RE team. You will get a preview to approve.')
      router.refresh()
    } catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }

  async function viewFile() {
    if (!open) return
    setBusy('file'); setError(null)
    try { const out = await post(`/api/plot-maps/requests/${open.id}`, { orgId, action: 'file' }); window.open(out.url, '_blank', 'noopener') }
    catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }

  async function act(action: 'cancel' | 'changes' | 'go_live') {
    if (!open) return
    if (action === 'cancel' && !window.confirm('Cancel this map request? The file you sent is deleted.')) return
    setBusy(action); setError(null); setDone(null)
    try {
      const links = action === 'go_live' && preview ? preview.suggestions.filter((s) => !skip.has(s.shapeId)).map((s) => ({ shapeId: s.shapeId, unitId: s.unitId })) : undefined
      const out = await post(`/api/plot-maps/requests/${open.id}`, { orgId, action, ...(action === 'changes' ? { note: changes.trim() } : {}), ...(links ? { links } : {}) })
      if (action === 'go_live') setDone(`Your map is live${out.linked ? `, with ${out.linked} plots linked to their units` : ''}.`)
      if (action === 'changes') { setChanges(''); setAsking(false); setDone('Sent back to the RE team with your notes.') }
      router.refresh()
    } catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }

  const spin = (k: string) => busy === k ? <Loader2 className="animate-spin" aria-hidden /> : null

  return (
    <section aria-label="Plot map set-up" className="surface-raised space-y-3 rounded-2xl border border-default bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-foreground">{!open ? 'Upload your blueprint' : open.status === 'preview_sent' ? 'Review your map' : 'The RE team is building your map'}</h2>
        {open && <Badge tone={open.status === 'preview_sent' ? 'brand' : 'info'}>{open.statusLabel}</Badge>}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {done && <Alert tone="success">{done}</Alert>}

      {!open && (
        <>
          <p className="text-[13px] text-muted">
            Send the approved layout — DWG or DXF works best, or a PDF, SVG, PNG or JPG. The RE team draws every plot and its number
            and sends you a preview. You confirm which plot is which unit and approve it to go live. Your inventory, prices and
            bookings are never changed.
          </p>
          {last?.status === 'rejected' && last.staffMessage && <Alert tone="warning">Your last request ({last.fileName}) was returned on {day(last.closedAt)}: {last.staffMessage}</Alert>}
          <Field label="Blueprint file" hint="DWG, DXF, PDF, SVG, PNG or JPG — up to 25 MB.">
            <input type="file" accept={ACCEPT} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null) }}
              className="block w-full text-[13px] text-foreground file:mr-3 file:min-h-9 file:rounded-lg file:border-0 file:bg-surface-hover file:px-3 file:text-[13px] file:font-medium file:text-foreground" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Phase (optional)"><Input maxLength={80} placeholder="e.g. Phase 2" value={scope.phaseName} onChange={(e) => setScope({ ...scope, phaseName: e.target.value })} /></Field>
            <Field label="Tower (optional)"><Input maxLength={80} placeholder="e.g. Tower A" value={scope.towerName} onChange={(e) => setScope({ ...scope, towerName: e.target.value })} /></Field>
            <Field label="Floors (optional)"><Input maxLength={80} placeholder="e.g. 2–14 typical" value={scope.floorInfo} onChange={(e) => setScope({ ...scope, floorInfo: e.target.value })} /></Field>
          </div>
          <Field label="Notes for the RE team (optional)" hint="For example which page has the layout, or what to leave out.">
            <Textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <Button onClick={send} disabled={!file || !!busy}>{spin('send') ?? <Upload aria-hidden />} Submit to RE Team</Button>
        </>
      )}

      {open && open.status !== 'preview_sent' && (
        <div className="space-y-2 text-[13px]">
          <p className="text-muted">
            {open.status === 'pending_review' ? 'The RE team has your blueprint and will start shortly.' : 'The RE team is drawing your plots and checking every number.'}
            {' '}You will be notified when the preview is ready. Sent {day(open.createdAt)}.
          </p>
          {open.clientMessage && <p><span className="text-muted">Your requested changes:</span> {open.clientMessage}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={viewFile} disabled={!!busy}>{spin('file') ?? <Download aria-hidden />} <span className="max-w-56 truncate">{open.fileName}</span></Button>
            <Button variant="ghost" onClick={() => act('cancel')} disabled={!!busy}>{spin('cancel') ?? <X aria-hidden />} Cancel request</Button>
          </div>
        </div>
      )}

      {open?.status === 'preview_sent' && (
        <div className="space-y-3">
          {open.staffMessage && <p className="text-[13px]"><span className="text-muted">From the RE team:</span> {open.staffMessage}</p>}
          {preview?.imageUrl && (
            <Button size="sm" variant="ghost" aria-pressed={overlay} onClick={() => setOverlay((v) => !v)}>
              {overlay ? <EyeOff aria-hidden /> : <Eye aria-hidden />} {overlay ? 'Hide plot outlines' : 'Show plot outlines'}
            </Button>
          )}
          {preview?.imageUrl ? (
            <TracePreview overlay={overlay} imageUrl={preview.imageUrl} width={preview.width} height={preview.height}
              shapes={preview.shapes.map((s) => ({ label: s.label, points: s.points, linked: s.linked, flagged: preview.flagged.some((f) => s.label === f || s.label.startsWith(`${f} (`)) }))}
              caption={`${preview.shapes.length} plots · ${preview.suggestions.length} match a unit by number`} />
          ) : <Alert tone="info">The preview image could not be loaded. Reload the page.</Alert>}
          {preview?.sizes && <PlotSizeCheck sizes={preview.sizes} />}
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
                <Button onClick={() => act('changes')} disabled={!!busy || changes.trim().length < 3}>{spin('changes') ?? <Send aria-hidden />} Send to the RE team</Button>
                <Button variant="ghost" onClick={() => setAsking(false)} disabled={!!busy}>Back</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {canApprove
                ? <Button onClick={() => act('go_live')} disabled={!!busy || !preview?.shapes.length}>{spin('go_live') ?? <CheckCircle2 aria-hidden />} Approve &amp; Publish Live</Button>
                : <p className="self-center text-[12px] text-muted">An owner or admin approves the map to go live.</p>}
              <Button variant="secondary" onClick={() => setAsking(true)} disabled={!!busy}>Request Changes</Button>
              <Button variant="ghost" onClick={() => act('cancel')} disabled={!!busy}>{spin('cancel') ?? <X aria-hidden />} Cancel request</Button>
            </div>
          )}
          <p className="text-[12px] text-muted">Approving publishes this version for your team (it replaces any published version of this map) and records it in your audit log.</p>
        </div>
      )}
    </section>
  )
}
