'use client'
// components/inventory/UnitQuoteDialog.tsx — an instant quote for one unit: area × rate with the workspace's standard
// charges and taxes pre-filled (each can be switched off for this quote), the all-in total, and one tap to send it on
// WhatsApp. Choosing the buyer links the unit to their lead, notes the quote, and adds their personal plot-map link
// (its first open alerts the rep) when the project has a shared map.
import { useEffect, useMemo, useState } from 'react'
import { MessageCircle, Copy, Check } from 'lucide-react'
import { ModalShell } from '@/components/ui/modal-shell'
import { Button, Input } from '@/components/ui'
import { costSheet, inr, type Charge } from '@/lib/calculators/finance'

type QuoteData = {
  unit: { id: string; unitNumber: string; projectName: string; area: number; areaUnit: string; rate: number; floor: number | null; corner?: boolean; facing?: string | null }
  settings: { gstPct: number; stampDutyPct: number; registrationPct: number; charges: Charge[] }
  /** PLC for this unit (corner, facing, floor rise), from the workspace's rules. */
  premiums?: Charge[]
}

export function UnitQuoteDialog({ unitId, orgId, onClose }: { unitId: string; orgId: string; onClose: () => void }) {
  const [data, setData] = useState<QuoteData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [rate, setRate] = useState(0)
  const [off, setOff] = useState<Record<string, boolean>>({})
  const [q, setQ] = useState('')
  const [buyers, setBuyers] = useState<{ id: string; name: string; phone: string | null }[]>([])
  const [buyer, setBuyer] = useState<{ id: string; name: string; phone: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    fetch(`/api/inventory/${unitId}/quote`).then(async (r) => {
      const d = await r.json().catch(() => ({}))
      if (!r.ok) return setError(d.error ?? 'Could not load the unit.')
      setData(d); setRate(d.unit.rate)
    }).catch(() => setError('Network error.'))
  }, [unitId])

  const sheet = useMemo(() => {
    if (!data) return null
    const s = data.settings
    return costSheet({
      area: data.unit.area, rate,
      charges: [...(data.premiums ?? []), ...s.charges].filter((c) => c.amount > 0 && !off[c.label]),
      gstPct: off.GST ? 0 : s.gstPct, stampDutyPct: off['Stamp duty'] ? 0 : s.stampDutyPct, registrationPct: off.Registration ? 0 : s.registrationPct,
    })
  }, [data, rate, off])

  async function findBuyers(v: string) {
    setQ(v); setBuyer(null)
    if (v.trim().length < 2) return setBuyers([])
    const r = await fetch(`/api/search?orgId=${orgId}&q=${encodeURIComponent(v.trim())}`).catch(() => null)
    setBuyers(r?.ok ? ((await r.json()).leads ?? []).slice(0, 6) : [])
  }

  function message(mapUrl: string | null) {
    if (!data || !sheet) return ''
    const u = data.unit
    const lines = [
      `${buyer ? `Hi ${buyer.name.split(' ')[0]}, h` : 'H'}ere is the cost sheet for ${u.unitNumber}${u.projectName ? ` at ${u.projectName}` : ''}:`,
      `• ${u.area.toLocaleString('en-IN')} ${u.areaUnit} × ${inr(rate)} = ${inr(sheet.base)}`,
      ...sheet.lines.map((l) => `• ${l.label}: ${inr(l.amount)}`),
      ...(sheet.gst ? [`• GST: ${inr(sheet.gst)}`] : []),
      ...(sheet.stampDuty ? [`• Stamp duty: ${inr(sheet.stampDuty)}`] : []),
      ...(sheet.registration ? [`• Registration: ${inr(sheet.registration)}`] : []),
      `*All-in: ${inr(sheet.total)}*`,
      ...(mapUrl ? [``, `See the plot live on the map: ${mapUrl}`] : []),
      ``, `An estimate; the final cost sheet is confirmed at booking.`,
    ]
    return lines.join('\n')
  }

  async function send() {
    if (!data || !sheet) return
    setBusy(true); setError(null)
    try {
      let mapUrl: string | null = null, phone: string | null = buyer?.phone ?? null
      if (buyer) {
        const r = await fetch(`/api/leads/${buyer.id}/quote`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unitId, total: sheet.total, summary: `${data.unit.area} ${data.unit.areaUnit} at ${inr(rate)}` }) })
        const out = await r.json().catch(() => ({}))
        if (!r.ok) { setError(out.error ?? 'Could not save the quote.'); return }
        mapUrl = out.mapUrl; phone = out.phone ?? phone
      }
      const text = encodeURIComponent(message(mapUrl))
      window.open(phone ? `https://wa.me/${phone.replace(/\D/g, '')}?text=${text}` : `https://wa.me/?text=${text}`, '_blank', 'noopener')
    } finally { setBusy(false) }
  }

  const toggles = data ? [
    ...(data.premiums ?? []).map((c) => c.label),
    ...data.settings.charges.filter((c) => c.amount > 0).map((c) => c.label),
    ...(data.settings.gstPct ? ['GST'] : []), ...(data.settings.stampDutyPct ? ['Stamp duty'] : []), ...(data.settings.registrationPct ? ['Registration'] : []),
  ] : []

  return (
    <ModalShell onClose={onClose} label="Share a quote" size="md">
      <div className="space-y-4 p-5">
        <div>
          <h2 className="text-[17px] font-semibold">Quote{data ? ` — ${data.unit.unitNumber}` : ''}</h2>
          {data && <p className="text-[12px] text-muted">{[data.unit.projectName, data.unit.corner ? 'Corner' : null, data.unit.facing ? `${data.unit.facing} facing` : null, data.unit.floor != null ? `Floor ${data.unit.floor}` : null].filter(Boolean).join(' · ')}</p>}
        </div>
        {error && <p className="text-[13px] text-danger">{error}</p>}
        {!data ? (!error && <p className="text-[13px] text-muted">Loading…</p>) : (
          <>
            <div className="grid grid-cols-2 gap-3 text-[13px]">
              <div><p className="text-muted">Area</p><p className="font-semibold">{data.unit.area.toLocaleString('en-IN')} {data.unit.areaUnit}</p></div>
              <label className="grid gap-1"><span className="text-muted">Rate (₹ per {data.unit.areaUnit})</span>
                <Input type="number" inputMode="numeric" min={0} value={rate || ''} onChange={(e) => setRate(Number(e.target.value) || 0)} /></label>
            </div>
            {toggles.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {toggles.map((t) => (
                  <button key={t} type="button" aria-pressed={!off[t]} onClick={() => setOff((o) => ({ ...o, [t]: !o[t] }))}
                    className={`min-h-9 rounded-full border px-3 text-[12px] font-medium ${off[t] ? 'border-default text-muted line-through' : 'border-brand bg-brand-light text-brand'}`}>{t}</button>
                ))}
              </div>
            )}
            {sheet && (
              <dl className="space-y-1 rounded-xl border border-default bg-surface-sunken/50 p-3 text-[13px]">
                <div className="flex justify-between"><dt className="text-muted">Unit value</dt><dd>{inr(sheet.base)}</dd></div>
                {sheet.lines.map((l) => <div key={l.label} className="flex justify-between"><dt className="text-muted">{l.label}</dt><dd>{inr(l.amount)}</dd></div>)}
                {sheet.gst > 0 && <div className="flex justify-between"><dt className="text-muted">GST</dt><dd>{inr(sheet.gst)}</dd></div>}
                {sheet.stampDuty > 0 && <div className="flex justify-between"><dt className="text-muted">Stamp duty</dt><dd>{inr(sheet.stampDuty)}</dd></div>}
                {sheet.registration > 0 && <div className="flex justify-between"><dt className="text-muted">Registration</dt><dd>{inr(sheet.registration)}</dd></div>}
                <div className="flex justify-between border-t border-default pt-1.5 text-[15px] font-semibold"><dt>All-in</dt><dd>{inr(sheet.total)}</dd></div>
              </dl>
            )}
            <div>
              <label htmlFor="quoteBuyer" className="mb-1 block text-[13px] font-medium">Buyer (optional)</label>
              <Input id="quoteBuyer" value={buyer ? buyer.name : q} onChange={(e) => void findBuyers(e.target.value)} placeholder="Type a name or phone — links the unit and logs the quote" autoComplete="off" />
              {!buyer && buyers.length > 0 && (
                <ul className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-default bg-surface">
                  {buyers.map((b) => <li key={b.id}><button type="button" onClick={() => { setBuyer(b); setBuyers([]) }} className="flex min-h-11 w-full items-center justify-between px-3 text-left text-[13px] hover:bg-surface-hover"><span className="font-medium">{b.name}</span><span className="text-muted">{b.phone ?? ''}</span></button></li>)}
                </ul>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void send()} loading={busy}><MessageCircle aria-hidden /> Send on WhatsApp</Button>
              <Button variant="secondary" onClick={() => { void navigator.clipboard.writeText(message(null)); setCopied(true) }}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? 'Copied' : 'Copy'}</Button>
            </div>
          </>
        )}
      </div>
    </ModalShell>
  )
}
