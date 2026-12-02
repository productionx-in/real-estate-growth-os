'use client'
// components/calculators/UnitCostLoader.tsx — Calculators → Cost sheet, inside a workspace: load a real unit (project →
// unit) to fill area, rate, the unit's PLC (corner / facing / floor rise) and the workspace's charges and taxes; then
// send the sheet to a buyer — it opens WhatsApp to them and saves a timestamped note of the quote on their lead
// (POST /api/leads/[id]/quote, which also links the unit to the lead). The server checks every step.
import { useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { Button, Input, Select } from '@/components/ui'
import type { Charge } from '@/lib/calculators/finance'

export interface LoadedUnit {
  id: string; unitNumber: string; projectName: string; area: number; areaUnit: string; rate: number
  charges: Charge[]; gstPct: number; stampDutyPct: number; registrationPct: number
}
type UnitRow = { id: string; unit_number: string; status: string }

export function UnitCostLoader({ orgId, projects, onLoad }: { orgId: string; projects: { id: string; name: string }[]; onLoad: (u: LoadedUnit) => void }) {
  const [projectId, setProjectId] = useState('')
  const [units, setUnits] = useState<UnitRow[]>([])
  const [unitId, setUnitId] = useState('')
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle')
  void orgId

  async function pickProject(id: string) {
    setProjectId(id); setUnitId(''); setUnits([])
    if (!id) return
    setState('loading')
    const res = await fetch(`/api/inventory?projectId=${id}&pageSize=500`).catch(() => null)
    const out = res?.ok ? await res.json().catch(() => null) : null
    setUnits(((out?.items ?? []) as UnitRow[]).filter((u) => u.status !== 'sold'))
    setState(out ? 'idle' : 'error')
  }
  async function pickUnit(id: string) {
    setUnitId(id)
    if (!id) return
    setState('loading')
    const res = await fetch(`/api/inventory/${id}/quote`).catch(() => null)
    const q = res?.ok ? await res.json().catch(() => null) : null
    if (!q?.unit) { setState('error'); return }
    setState('idle')
    onLoad({
      id: q.unit.id, unitNumber: q.unit.unitNumber, projectName: q.unit.projectName, area: q.unit.area, areaUnit: q.unit.areaUnit, rate: q.unit.rate,
      charges: [...(q.premiums ?? []), ...q.settings.charges.filter((c: Charge) => c.amount > 0)],
      gstPct: q.settings.gstPct, stampDutyPct: q.settings.stampDutyPct, registrationPct: q.settings.registrationPct,
    })
  }

  return (
    <div className="grid gap-2 rounded-xl border border-brand/25 bg-brand-light/40 p-3 sm:grid-cols-2">
      <p className="text-[12px] font-medium text-foreground sm:col-span-2">Load from a project and unit — area, rate, PLC and taxes fill in from live inventory</p>
      <Select aria-label="Project" value={projectId} onChange={(e) => void pickProject(e.target.value)}>
        <option value="">Choose a project</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </Select>
      <Select aria-label="Unit" value={unitId} disabled={!projectId || state === 'loading'} onChange={(e) => void pickUnit(e.target.value)}>
        <option value="">{state === 'loading' ? 'Loading…' : units.length ? 'Choose a unit' : projectId ? 'No units to quote' : 'Then a unit'}</option>
        {units.map((u) => <option key={u.id} value={u.id}>{u.unit_number}{u.status !== 'available' ? ` (${u.status.replace('_', ' ')})` : ''}</option>)}
      </Select>
      {state === 'error' && <p className="text-[12px] text-danger sm:col-span-2">Couldn’t load that. Try again.</p>}
    </div>
  )
}

/** Send the cost sheet to a buyer: WhatsApp to their number, and a timestamped quote note on their lead. */
export function SendToBuyer({ orgId, unitId, total, summary, message }: { orgId: string; unitId: string; total: number; summary: string; message: string }) {
  const [q, setQ] = useState('')
  const [buyers, setBuyers] = useState<{ id: string; name: string; phone: string | null }[]>([])
  const [buyer, setBuyer] = useState<{ id: string; name: string; phone: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  async function find(v: string) {
    setQ(v); setBuyer(null)
    if (v.trim().length < 2) return setBuyers([])
    const r = await fetch(`/api/search?orgId=${orgId}&q=${encodeURIComponent(v.trim())}`).catch(() => null)
    setBuyers(r?.ok ? ((await r.json()).leads ?? []).slice(0, 6) : [])
  }
  async function send() {
    if (!buyer) return
    setBusy(true); setNote(null)
    const r = await fetch(`/api/leads/${buyer.id}/quote`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unitId, total, summary: summary.slice(0, 600) }) }).catch(() => null)
    const out = r ? await r.json().catch(() => ({})) : {}
    setBusy(false)
    if (!r?.ok) { setNote(out.error ?? 'Could not save the quote to the lead.'); return }
    const phone = (out.phone ?? buyer.phone ?? '').replace(/\D/g, '')
    const text = encodeURIComponent(`${message}${out.mapUrl ? `\n\nSee the plot live on the map: ${out.mapUrl}` : ''}`)
    window.open(phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`, '_blank', 'noopener')
    setNote(`Saved on ${buyer.name.split(' ')[0]}’s lead.`)
  }
  return (
    <div className="surface-raised space-y-2 rounded-xl border border-default bg-surface p-3">
      <p className="text-[12px] font-medium">Send to a buyer — saved on their lead</p>
      <Input value={buyer ? buyer.name : q} onChange={(e) => void find(e.target.value)} placeholder="Buyer name or phone" autoComplete="off" aria-label="Buyer" />
      {!buyer && buyers.length > 0 && (
        <ul className="max-h-40 overflow-y-auto rounded-lg border border-default">
          {buyers.map((b) => <li key={b.id}><button type="button" onClick={() => { setBuyer(b); setBuyers([]) }} className="flex min-h-10 w-full items-center justify-between px-3 text-left text-[13px] hover:bg-surface-hover"><span className="font-medium">{b.name}</span><span className="text-[12px] text-muted">{b.phone ?? ''}</span></button></li>)}
        </ul>
      )}
      <Button size="sm" disabled={!buyer} loading={busy} onClick={() => void send()}><MessageCircle aria-hidden /> Send on WhatsApp &amp; save</Button>
      {note && <p className="text-[12px] text-muted">{note}</p>}
    </div>
  )
}
