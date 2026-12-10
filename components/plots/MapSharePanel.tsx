'use client'
// components/plots/MapSharePanel.tsx — more ways to share a live plot map: a QR code for the site office and
// brochures, and each channel partner's own tagged link (buyers who enquire through it are credited to the partner
// for the attribution window).
import { HintLine } from '@/components/ui'
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Check, Copy, Download } from 'lucide-react'
import { Button, Select } from '@/components/ui'

export function MapSharePanel({ orgId, layoutId, link }: { orgId: string; layoutId: string; link: string }) {
  const [qr, setQr] = useState<string | null>(null)
  const [partners, setPartners] = useState<{ id: string; firm_name: string }[]>([])
  const [partnerId, setPartnerId] = useState('')
  const [partnerLink, setPartnerLink] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    QRCode.toDataURL(link, { width: 480, margin: 2, errorCorrectionLevel: 'M' }).then(setQr).catch(() => setQr(null))
  }, [link])
  useEffect(() => {
    fetch(`/api/sales/channel-partners?orgId=${orgId}&status=active`).then((r) => (r.ok ? r.json() : { data: [] })).then((d) => setPartners(d.data ?? [])).catch(() => {})
  }, [orgId])

  async function makePartnerLink(id: string) {
    setPartnerId(id); setPartnerLink(''); setError(null); setCopied(false)
    if (!id) return
    const res = await fetch(`/api/plot-layouts/${layoutId}/partner-link`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, partnerId: id }) })
    const out = await res.json().catch(() => ({}))
    if (!res.ok) return setError(out.error ?? 'Could not make the link.')
    setPartnerLink(out.url)
  }

  return (
    <div className="grid gap-4 border-t border-default pt-3 sm:grid-cols-[160px_1fr]">
      <div className="space-y-1.5">
        <p className="text-[13px] font-medium text-foreground">QR code</p>
        {qr ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="QR code for the public map link" width={160} height={160} className="rounded-lg border border-default bg-[#fff]" />
            <a href={qr} download="plot-map-qr.png" className="inline-flex min-h-9 items-center gap-1 text-[12px] font-medium text-brand hover:underline"><Download className="size-3.5" aria-hidden /> Download for print</a>
          </>
        ) : <p className="text-[12px] text-muted">Making the QR code…</p>}
      </div>
      <div className="space-y-1.5">
        <p className="text-[13px] font-medium text-foreground">Channel partner links</p>
        <HintLine className="text-[12px] text-muted">Each partner gets their own link. Buyers who enquire through it are credited to that partner for your attribution window (45 days unless changed in Settings → Sales structure).</HintLine>
        {partners.length === 0 ? <p className="text-[12px] text-subtle">No active channel partners yet — add them under Sales &amp; partners.</p> : (
          <Select aria-label="Channel partner" value={partnerId} onChange={(e) => void makePartnerLink(e.target.value)}>
            <option value="">Choose a partner…</option>
            {partners.map((p) => <option key={p.id} value={p.id}>{p.firm_name}</option>)}
          </Select>
        )}
        {partnerLink && (
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md bg-surface-sunken px-2 py-1.5 text-[12px]">{partnerLink}</code>
            <Button size="sm" variant="secondary" onClick={() => { void navigator.clipboard.writeText(partnerLink); setCopied(true) }}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? 'Copied' : 'Copy'}</Button>
          </div>
        )}
        {error && <p className="text-[12px] text-danger">{error}</p>}
      </div>
    </div>
  )
}
