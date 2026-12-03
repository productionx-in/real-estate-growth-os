'use client'
// components/leads/LeadMapCard.tsx — the lead on the plot map: the plots/units they asked about, a channel partner's
// attribution credit, and "Share the map" — a link for this buyer only; when they open it you get an alert.
import { useState } from 'react'
import Link from 'next/link'
import { Check, Copy, MapPinned, MessageCircle } from 'lucide-react'
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Select } from '@/components/ui'
import type { LeadSpatial } from '@/lib/dal/spatial'

const fmt = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso))

export function LeadMapCard({ orgSlug, leadId, leadName, leadPhone, spatial, layouts, canShare }: {
  orgSlug: string; leadId: string; leadName: string; leadPhone: string | null; spatial: LeadSpatial
  layouts: { id: string; label: string }[]; canShare: boolean
}) {
  const [layoutId, setLayoutId] = useState(layouts[0]?.id ?? '')
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!spatial.units.length && !spatial.partner && !spatial.shares.length && !(canShare && layouts.length)) return null

  async function share() {
    setBusy(true); setError(null); setCopied(false)
    try {
      const res = await fetch(`/api/leads/${leadId}/map-share`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ layoutId }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) return setError(out.error ?? 'Could not make the link.')
      setUrl(out.url)
    } finally { setBusy(false) }
  }
  const wa = url && leadPhone ? `https://wa.me/${leadPhone.replace(/\D/g, '')}?text=${encodeURIComponent(`Hi ${leadName.split(' ')[0]}, here is the live plot map — tap any plot to see its details: ${url}`)}` : ''

  return (
    <Card className="rounded-2xl">
      <CardHeader className="px-5 pt-5"><CardTitle className="flex items-center gap-2 text-[15px]"><MapPinned className="size-4 text-brand" aria-hidden /> Plot map</CardTitle></CardHeader>
      <CardContent className="space-y-3 p-5 pt-3 text-[13px]">
        {spatial.units.length > 0 && (
          <div>
            <p className="mb-1 text-[12px] font-medium text-muted">Asked about</p>
            <ul className="flex flex-wrap gap-1.5">
              {spatial.units.map((u) => (
                <li key={u.unitId}><Link href={`/${orgSlug}/projects/${u.projectId}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-default px-3 hover:border-brand">
                  <span className="font-semibold">{u.unitNumber}</span><span className="text-muted">{u.projectName}</span><Badge tone={u.status === 'available' ? 'success' : 'neutral'}>{u.status.replace(/_/g, ' ')}</Badge>
                </Link></li>
              ))}
            </ul>
          </div>
        )}
        {spatial.partner && (
          <p>Channel partner: <span className="font-semibold">{spatial.partner.name}</span>{' '}
            <span className="text-muted">{spatial.partner.active ? `· credited until ${fmt(spatial.partner.lockedUntil)}` : '· credit expired'}</span></p>
        )}
        {spatial.shares.length > 0 && (
          <p className="text-muted">Map shared {spatial.shares.length}× · {spatial.shares.some((s) => s.views > 0) ? `last opened ${fmt(spatial.shares.find((s) => s.lastViewedAt)?.lastViewedAt ?? spatial.shares[0].createdAt)}` : 'not opened yet'}</p>
        )}
        {canShare && layouts.length > 0 && (
          <div className="space-y-2 border-t border-default pt-3">
            <p className="text-[12px] text-muted">Send this buyer the live map. You get an alert the moment they open it.</p>
            <div className="flex flex-wrap gap-2">
              {layouts.length > 1 && (
                <Select aria-label="Which map" value={layoutId} onChange={(e) => { setLayoutId(e.target.value); setUrl('') }} className="min-w-0 flex-1">
                  {layouts.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                </Select>
              )}
              <Button size="sm" onClick={share} loading={busy} disabled={!layoutId}>Share the map</Button>
            </div>
            {url && (
              <div className="flex flex-wrap gap-2">
                {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="btn-primary inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-brand px-3 text-[13px] font-medium text-brand-foreground hover:bg-brand-hover"><MessageCircle className="size-4" aria-hidden /> Send on WhatsApp</a>}
                <Button size="sm" variant="secondary" onClick={() => { void navigator.clipboard.writeText(url); setCopied(true) }}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? 'Copied' : 'Copy link'}</Button>
              </div>
            )}
            {error && <p className="text-[12px] text-danger">{error}</p>}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
