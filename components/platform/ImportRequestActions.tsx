'use client'
// components/platform/ImportRequestActions.tsx — staff actions on one import request (POST
// /api/admin/import-requests/[id]): run Rio's reader, send the prepared draft to the workspace (with an optional
// message), or return the request with a reason the workspace sees.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Play, Send, Undo2 } from 'lucide-react'
import { Alert, Button, Field, Textarea } from '@/components/ui'

export function ImportRequestActions({ requestId, status, hasDraft }: { requestId: string; status: string; hasDraft: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState('')

  async function act(action: 'run' | 'send' | 'reject') {
    setBusy(action); setError(null)
    try {
      const res = await fetch(`/api/admin/import-requests/${requestId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'run' ? { action } : { action, message: message.trim() || null }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not save.'); return }
      setMessage(''); router.refresh()
    } catch { setError('Network error. Please try again.') } finally { setBusy(null) }
  }

  const canRun = status === 'pending_review' || status === 'processing'
  return (
    <div className="space-y-3">
      {error && <Alert tone="danger">{error}</Alert>}
      <Field label="Message to the workspace" hint="Shown with the draft, or as the reason when you return the request.">
        <Textarea rows={2} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        {canRun && (
          <Button variant={hasDraft ? 'secondary' : 'primary'} onClick={() => act('run')} disabled={!!busy}>
            {busy === 'run' ? <Loader2 className="animate-spin" aria-hidden /> : <Play aria-hidden />} {hasDraft ? 'Run the reader again' : 'Run Rio’s reader'}
          </Button>
        )}
        {status === 'processing' && hasDraft && (
          <Button onClick={() => act('send')} disabled={!!busy}>{busy === 'send' ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Send draft to the workspace</Button>
        )}
        <Button variant="ghost" onClick={() => act('reject')} disabled={!!busy || message.trim().length < 5} title={message.trim().length < 5 ? 'Write the reason first' : undefined}>
          {busy === 'reject' ? <Loader2 className="animate-spin" aria-hidden /> : <Undo2 aria-hidden />} Return to the workspace
        </Button>
      </div>
      {status === 'ready_for_client' && <p className="text-[12px] text-muted">The draft is with the workspace. They confirm it, or send it back with changes.</p>}
    </div>
  )
}
