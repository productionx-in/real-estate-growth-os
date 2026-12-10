'use client'
// components/inbox/InboxReply.tsx — the reply area of a WhatsApp conversation with Rio's help: "Rio brief" reads the buyer's
// latest messages and shows what they want, a 30-second brief and a reply draft. "Use draft" fills the reply box so the
// rep can edit and send it; Rio never sends anything.
import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Alert, Button } from '@/components/ui'
import { Composer, type TemplateChoice } from '@/components/inbox/Composer'
import type { ReplyMode } from '@/lib/integrations/whatsapp/inbox-rules'

interface Brief { pills: string[]; brief: string; draft: string; units: { label: string; project: string }[]; ai: boolean }

export function InboxReply({ orgId, conversationId, reply, templates }: { orgId: string; conversationId: string; reply: ReplyMode; templates: TemplateChoice[] }) {
  const [brief, setBrief] = useState<Brief | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ n: number; text: string }>({ n: 0, text: '' })

  async function ask() {
    setBusy(true); setError(null)
    try {
      const res = await fetch(`/api/whatsapp/conversations/${conversationId}/rio-brief`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) setError(out.error ?? 'Rio could not read this conversation.')
      else setBrief(out)
    } catch { setError('Network error. Please try again.') } finally { setBusy(false) }
  }

  return (
    <div>
      <div className="space-y-2 border-t border-default bg-surface px-3 pt-3">
        {!brief && <Button size="sm" variant="secondary" onClick={ask} disabled={busy}><Sparkles aria-hidden /> {busy ? 'Rio is reading…' : 'Rio brief'}</Button>}
        {error && <Alert tone="warning">{error}</Alert>}
        {brief && (
          <div className="space-y-2 rounded-lg border border-default bg-surface-sunken p-3 text-[13px]" aria-live="polite">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-brand"><Sparkles className="size-3.5" aria-hidden /> Rio brief · 30 seconds</p>
            {brief.pills.length > 0 && <ul className="flex flex-wrap gap-1.5" aria-label="What the buyer wants">{brief.pills.map((p) => <li key={p} className="rounded-full bg-brand-light px-2.5 py-0.5 text-[12px] font-medium text-brand">{p}</li>)}</ul>}
            <p className="text-foreground">{brief.brief}</p>
            <div className="rounded-md border border-default bg-surface p-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-subtle">Reply draft · for you to review</p>
              <p className="mt-1 whitespace-pre-wrap text-foreground">{brief.draft}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {reply.mode === 'text' && <Button size="sm" onClick={() => setDraft((d) => ({ n: d.n + 1, text: brief.draft }))}>Use draft</Button>}
                <Button size="sm" variant="ghost" onClick={ask} disabled={busy}>{busy ? 'Reading…' : 'Refresh'}</Button>
              </div>
              {reply.mode !== 'text' && <p className="mt-1.5 text-[12px] text-muted">This conversation needs an approved template to reply, so the draft is for reference.</p>}
            </div>
            <p className="text-[11px] text-subtle">{brief.ai ? 'Written by Rio from the buyer’s messages and your available units.' : 'Read by rules from the buyer’s messages (no AI provider connected).'} Nothing is sent until you send it.</p>
          </div>
        )}
      </div>
      <Composer key={draft.n} orgId={orgId} conversationId={conversationId} reply={reply} templates={templates} initialText={draft.text} />
    </div>
  )
}
