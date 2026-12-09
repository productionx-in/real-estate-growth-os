'use client'
// components/platform/MapTicketActions.tsx — staff steps on a workspace's ticket about a live map
// (POST /api/admin/plot-map-tickets/[id]): start, mark done, or decline with a reason the workspace sees.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Loader2, Play, X } from 'lucide-react'
import { Alert, Button, Textarea } from '@/components/ui'

type Action = 'start' | 'resolve' | 'decline'

export function MapTicketActions({ ticketId, status }: { ticketId: string; status: string }) {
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
      setReply(''); router.refresh()
    } catch { setError('Network error. Please try again.') } finally { setBusy(null) }
  }
  const spin = (a: Action) => busy === a ? <Loader2 className="animate-spin" aria-hidden /> : null
  return (
    <div className="min-w-56 space-y-2">
      {error && <Alert tone="danger">{error}</Alert>}
      <Textarea rows={2} maxLength={1000} aria-label="Reply to the workspace" placeholder="Reply to the workspace" value={reply} onChange={(e) => setReply(e.target.value)} />
      <div className="flex flex-wrap gap-1.5">
        {status === 'open' && <Button size="sm" variant="secondary" onClick={() => act('start')} disabled={!!busy}>{spin('start') ?? <Play aria-hidden />} Start</Button>}
        <Button size="sm" onClick={() => act('resolve')} disabled={!!busy}>{spin('resolve') ?? <Check aria-hidden />} Done</Button>
        <Button size="sm" variant="ghost" onClick={() => act('decline')} disabled={!!busy || reply.trim().length < 3}>{spin('decline') ?? <X aria-hidden />} Decline</Button>
      </div>
    </div>
  )
}
