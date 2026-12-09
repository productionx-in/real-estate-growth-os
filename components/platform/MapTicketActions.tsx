'use client'
// components/platform/MapTicketActions.tsx — staff steps on a workspace's ticket about a live map
// (POST /api/admin/plot-map-tickets/[id]): start, mark done, or decline with a reason the workspace sees.
// Issue reports and map updates: "Create Fix Draft from Live" copies the live map (outlines, confirmed links) into a
// draft to correct in the Studio while the live map stays up, then "Publish fix" makes it live and closes the ticket.
// Removal requests: approve removal & archive (soft delete, restorable).
import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Check, CopyPlus, Loader2, Play, Rocket, X } from 'lucide-react'
import { Alert, Button, Textarea } from '@/components/ui'
import { MapLayoutActions } from '@/components/platform/MapLayoutActions'

type Action = 'start' | 'resolve' | 'decline' | 'fix_draft' | 'publish_fix'

export function MapTicketActions({ ticketId, status, kind, fixEditor, layoutId, layoutStatus }: {
  ticketId: string; status: string; kind?: string
  /** The Studio editor of this ticket's fix draft, when there is one. */
  fixEditor?: string | null
  layoutId?: string; layoutStatus?: string
}) {
  const router = useRouter()
  const [busy, setBusy] = useState<Action | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reply, setReply] = useState('')

  async function act(action: Action) {
    setBusy(action); setError(null)
    try {
      const res = await fetch(`/api/admin/plot-map-tickets/${ticketId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, reply: reply.trim() || null }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not save.'); return }
      if (action === 'fix_draft' && out.editor) { router.push(out.editor); return }
      setReply(''); router.refresh()
    } catch { setError('Network error. Please try again.') } finally { setBusy(null) }
  }
  const spin = (a: Action) => busy === a ? <Loader2 className="animate-spin" aria-hidden /> : null
  const fixable = kind === 'issue_report' || kind === 'map_update'
  return (
    <div className="min-w-56 space-y-2">
      {error && <Alert tone="danger">{error}</Alert>}
      <Textarea rows={2} maxLength={1000} aria-label="Reply to the workspace" placeholder="Reply to the workspace" value={reply} onChange={(e) => setReply(e.target.value)} />
      {fixable && (
        <div className="flex flex-wrap gap-1.5">
          {fixEditor ? (
            <>
              <Link href={fixEditor} className="inline-flex min-h-9 items-center rounded-lg border border-default px-3 text-[13px] font-medium text-brand hover:bg-surface-hover">Open fix draft</Link>
              <Button size="sm" onClick={() => act('publish_fix')} disabled={!!busy}>{spin('publish_fix') ?? <Rocket aria-hidden />} Publish fix</Button>
            </>
          ) : (
            <Button size="sm" onClick={() => act('fix_draft')} disabled={!!busy}>{spin('fix_draft') ?? <CopyPlus aria-hidden />} Create Fix Draft from Live</Button>
          )}
        </div>
      )}
      {kind === 'removal' && layoutId && layoutStatus && <MapLayoutActions layoutId={layoutId} status={layoutStatus} ticketId={ticketId} />}
      <div className="flex flex-wrap gap-1.5">
        {status === 'open' && <Button size="sm" variant="secondary" onClick={() => act('start')} disabled={!!busy}>{spin('start') ?? <Play aria-hidden />} Start</Button>}
        {!fixable && kind !== 'removal' && <Button size="sm" onClick={() => act('resolve')} disabled={!!busy}>{spin('resolve') ?? <Check aria-hidden />} Done</Button>}
        {fixable && <Button size="sm" variant="secondary" onClick={() => act('resolve')} disabled={!!busy} title="Close without a new map version">{spin('resolve') ?? <Check aria-hidden />} Done (no change)</Button>}
        <Button size="sm" variant="ghost" onClick={() => act('decline')} disabled={!!busy || reply.trim().length < 3}>{spin('decline') ?? <X aria-hidden />} Decline</Button>
      </div>
    </div>
  )
}
