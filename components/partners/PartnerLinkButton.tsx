'use client'
// components/partners/PartnerLinkButton.tsx — copy a channel partner's no-login buyer registration link (/b/CODE).
import { useState } from 'react'
import { Check, Link2 } from 'lucide-react'
import { Button } from '@/components/ui'

export function PartnerLinkButton({ orgId, partnerId }: { orgId: string; partnerId: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'copied' | 'error'>('idle')
  async function copy() {
    setState('busy')
    const res = await fetch(`/api/sales/channel-partners/${partnerId}/link`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId }) }).catch(() => null)
    const out = res?.ok ? await res.json() : null
    if (!out?.url) return setState('error')
    try { await navigator.clipboard.writeText(out.url); setState('copied') } catch { window.prompt('Registration link', out.url); setState('idle') }
  }
  return (
    <Button size="sm" variant="secondary" onClick={() => void copy()} loading={state === 'busy'} title="Brokers register buyers from this link without logging in; the first broker to register a buyer is credited for the workspace's attribution window">
      {state === 'copied' ? <Check aria-hidden /> : <Link2 aria-hidden />} {state === 'copied' ? 'Link copied' : state === 'error' ? 'Try again' : 'Registration link'}
    </Button>
  )
}
