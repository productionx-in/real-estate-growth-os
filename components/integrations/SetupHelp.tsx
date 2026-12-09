// components/integrations/SetupHelp.tsx — two one-click helpers on the Website and Portal cards: copy plain instructions
// to forward to a web developer or portal account manager, and ask the RE team to set it up (opens a support case that
// appears in the Console). Instructions never contain a secret unless the caller has one on screen and passes it in.
'use client'

import { useState } from 'react'
import { Check, ClipboardCopy, LifeBuoy } from 'lucide-react'
import { Button } from '@/components/ui'

export function SetupHelp({ orgId, topic, audience, instructions }: { orgId: string; topic: string; audience: 'Web Dev' | 'Portal AM'; instructions: string }) {
  const [copied, setCopied] = useState(false)
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')

  async function copy() {
    try { await navigator.clipboard.writeText(instructions); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* clipboard blocked */ }
  }
  async function request() {
    setState('sending')
    try {
      const res = await fetch('/api/help', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ orgId, subject: `Setup help: ${topic}`, category: 'question', body: `Please help us set up ${topic}. Requested from the Integration Centre.\n\n${instructions.replace(/Authorization: Bearer \S+|x-portal-api-key: \S+/g, '[key hidden]')}` }),
      })
      setState(res.ok ? 'sent' : 'error')
    } catch { setState('error') }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-default bg-surface-muted p-3 text-xs">
      <Button type="button" variant="secondary" size="sm" onClick={copy}>
        {copied ? <Check className="w-3.5 h-3.5" aria-hidden /> : <ClipboardCopy className="w-3.5 h-3.5" aria-hidden />}
        {copied ? 'Copied' : `Copy instructions for ${audience}`}
      </Button>
      <Button type="button" variant="secondary" size="sm" onClick={request} disabled={state === 'sending' || state === 'sent'}>
        <LifeBuoy className="w-3.5 h-3.5" aria-hidden />
        {state === 'sent' ? 'Request sent' : state === 'sending' ? 'Sending…' : 'Request RE Team Setup'}
      </Button>
      <span role="status" className="text-muted">
        {state === 'sent' ? 'The RE team has your request and will reply in Help & support.' : state === 'error' ? 'Could not send. Try again or use Help & support.' : ''}
      </span>
    </div>
  )
}
