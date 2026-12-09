'use client'
// components/platform/MapLayoutActions.tsx — staff lifecycle of a customer's map (POST /api/admin/plot-maps/layouts/[id]):
// Disable / Pause and resume, Approve Removal & Archive (soft delete; may close the workspace's removal request) and
// 1-Click Restore & Make Live. Pause and archive need a reason, which the workspace sees in-app and by e-mail.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Archive, Loader2, Pause, Play, RotateCcw } from 'lucide-react'
import { Alert, Button, Textarea } from '@/components/ui'

type Action = 'pause' | 'resume' | 'archive' | 'restore'

export function MapLayoutActions({ layoutId, status, ticketId }: { layoutId: string; status: string; ticketId?: string | null }) {
  const router = useRouter()
  const [busy, setBusy] = useState<Action | null>(null)
  const [asking, setAsking] = useState<'pause' | 'archive' | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function act(action: Action) {
    setBusy(action); setError(null)
    try {
      const res = await fetch(`/api/admin/plot-maps/layouts/${layoutId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason: reason.trim() || null, ticketId: action === 'archive' ? ticketId ?? null : null }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not change the map.'); return }
      setAsking(null); setReason(''); router.refresh()
    } catch { setError('Network error. Please try again.') } finally { setBusy(null) }
  }
  const spin = (a: Action) => (busy === a ? <Loader2 className="animate-spin" aria-hidden /> : null)
  return (
    <div className="min-w-56 space-y-2">
      {error && <Alert tone="danger">{error}</Alert>}
      {asking ? (
        <div className="space-y-2">
          <Textarea rows={2} maxLength={300} autoFocus aria-label={asking === 'pause' ? 'Why pause the map' : 'Why archive the map'}
            placeholder={asking === 'pause' ? 'Why pause it (the workspace sees this)' : 'Why archive it (the workspace sees this)'} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant={asking === 'archive' ? 'danger' : 'primary'} onClick={() => act(asking)} disabled={!!busy || reason.trim().length < 3}>
              {spin(asking) ?? (asking === 'pause' ? <Pause aria-hidden /> : <Archive aria-hidden />)} {asking === 'pause' ? 'Pause the map' : 'Approve removal & archive'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setAsking(null); setReason('') }} disabled={!!busy}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {status === 'published' && <Button size="sm" variant="secondary" onClick={() => setAsking('pause')}><Pause aria-hidden /> Disable / Pause</Button>}
          {status === 'paused' && <Button size="sm" onClick={() => act('resume')} disabled={!!busy}>{spin('resume') ?? <Play aria-hidden />} Resume</Button>}
          {(status === 'published' || status === 'paused' || status === 'draft') && <Button size="sm" variant="ghost" onClick={() => setAsking('archive')}><Archive aria-hidden /> {ticketId ? 'Approve removal & archive' : 'Archive'}</Button>}
          {status === 'archived' && <Button size="sm" onClick={() => act('restore')} disabled={!!busy}>{spin('restore') ?? <RotateCcw aria-hidden />} 1-Click Restore &amp; Make Live</Button>}
        </div>
      )}
    </div>
  )
}
