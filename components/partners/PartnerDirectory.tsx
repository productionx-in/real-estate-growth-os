'use client'
// components/partners/PartnerDirectory.tsx — Partners → Directory: the developer's own brokers (name, phone, firm,
// RERA, GST, brokerage %), each with a no-login registration link (/b/CODE, credited for the workspace's attribution window). Adding a partner goes
// through POST /api/sales/channel-partners (owners, admins and managers; the server checks).
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import { Alert, Button, Field, Input } from '@/components/ui'
import { StatusPill } from '@/components/ui/badge'
import { PartnerLinkButton } from '@/components/partners/PartnerLinkButton'
import type { ChannelPartner } from '@/lib/sales/types'

const EMPTY = { firmName: '', contactPerson: '', phone: '', reraRegistrationNumber: '', gstNumber: '', defaultCommissionRate: '' }

export function PartnerDirectory({ orgId, partners, canManage, linksOnly = false, days = 45 }: { orgId: string; partners: ChannelPartner[]; canManage: boolean; linksOnly?: boolean; days?: number }) {
  const router = useRouter()
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function save() {
    if (!form.firmName.trim() || !form.contactPerson.trim() || form.phone.replace(/\D/g, '').length < 10) { setError('Firm, contact person and a 10-digit phone are needed.'); return }
    setBusy(true); setError(null)
    const res = await fetch('/api/sales/channel-partners', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      orgId, firmName: form.firmName.trim(), contactPerson: form.contactPerson.trim(), phone: form.phone.trim(),
      reraRegistrationNumber: form.reraRegistrationNumber.trim() || null, gstNumber: form.gstNumber.trim() || null,
      defaultCommissionRate: form.defaultCommissionRate ? Number(form.defaultCommissionRate) : undefined,
    }) }).catch(() => null)
    const out = res ? await res.json().catch(() => ({})) : {}
    setBusy(false)
    if (!res?.ok) { setError(out.error ?? 'Could not add the partner.'); return }
    setForm(EMPTY); setAdding(false); router.refresh()
  }

  const active = partners.filter((p) => p.status === 'active')
  const list = linksOnly ? active : partners
  return (
    <div className="space-y-4">
      {linksOnly ? (
        <p className="text-[13px] text-muted">Each broker gets their own link. They register a buyer from their phone in seconds — no app, no password — and the buyer is credited to them for {days} days, with a timestamped receipt. The first broker to register a buyer keeps them; a later one sees when the earlier registration was made.</p>
      ) : canManage && (
        adding ? (
          <div className="surface-raised space-y-3 rounded-2xl border border-default bg-surface p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Firm or broker name" required><Input value={form.firmName} onChange={set('firmName')} maxLength={120} /></Field>
              <Field label="Contact person" required><Input value={form.contactPerson} onChange={set('contactPerson')} maxLength={120} /></Field>
              <Field label="Phone" required><Input type="tel" inputMode="tel" value={form.phone} onChange={set('phone')} placeholder="+91 98xxxxxxxx" /></Field>
              <Field label="RERA agent number"><Input value={form.reraRegistrationNumber} onChange={set('reraRegistrationNumber')} maxLength={60} /></Field>
              <Field label="GSTIN"><Input value={form.gstNumber} onChange={set('gstNumber')} maxLength={15} /></Field>
              <Field label="Brokerage %"><Input type="number" inputMode="decimal" min={0} max={20} step="0.25" value={form.defaultCommissionRate} onChange={set('defaultCommissionRate')} placeholder="e.g. 2" /></Field>
            </div>
            {error && <Alert tone="danger">{error}</Alert>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => { setAdding(false); setError(null) }}>Cancel</Button>
              <Button onClick={() => void save()} loading={busy}>Add partner</Button>
            </div>
          </div>
        ) : (
          <Button onClick={() => setAdding(true)}><Plus aria-hidden /> Add partner</Button>
        )
      )}

      <div className="surface-raised overflow-hidden rounded-2xl border border-default bg-surface">
        {list.length === 0 ? (
          <p className="p-8 text-center text-[13px] text-subtle">{linksOnly ? 'Add a partner first; their registration link appears here.' : 'No channel partners yet. Add brokers with their RERA details to track who brought each buyer.'}</p>
        ) : (
          <ul className="divide-y divide-default">
            {list.map((cp) => (
              <li key={cp.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-foreground">{cp.firm_name}</p>
                  <p className="mt-0.5 text-[12px] text-subtle">{cp.contact_person} · {cp.phone}{cp.rera_registration_number ? ` · RERA ${cp.rera_registration_number}` : ''}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!linksOnly && <span className="rounded bg-surface-hover px-2 py-0.5 text-[12px] font-medium text-muted">{cp.default_commission_rate}% brokerage</span>}
                  {!linksOnly && cp.status !== 'active' && <StatusPill tone="warning" className="capitalize">{cp.status}</StatusPill>}
                  {cp.status === 'active' && <PartnerLinkButton orgId={orgId} partnerId={cp.id} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
