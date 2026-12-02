'use client'
// components/partners/BrokerRegisterForm.tsx — the 10-second buyer registration on a partner's no-login link.
import { useState } from 'react'
import { Alert, Button, Input, Select, Textarea } from '@/components/ui'

export function BrokerRegisterForm({ code, projects }: { code: string; projects: { id: string; name: string }[] }) {
  const [f, setF] = useState({ name: '', phone: '', project: projects.length === 1 ? projects[0].id : '', note: '', website: '' })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null)
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null)
    try {
      const res = await fetch(`/api/public/broker/${code}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: f.name, phone: f.phone, project: f.project || null, note: f.note || undefined, website: f.website || undefined }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) return setMsg({ tone: 'danger', text: out.error ?? 'Could not register. Please try again.' })
      if (out.status === 'already_registered') return setMsg({ tone: 'warning', text: 'This buyer is already registered with the developer by another partner.' })
      setMsg({ tone: 'success', text: `${f.name} is registered to you for 45 days. The developer’s team will call them shortly.` })
      setF({ ...f, name: '', phone: '', note: '' })
    } finally { setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="surface-raised space-y-3 rounded-2xl border border-default bg-surface p-5">
      <label className="grid gap-1 text-[13px] font-medium">Buyer’s name<Input required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="off" /></label>
      <label className="grid gap-1 text-[13px] font-medium">Buyer’s phone<Input required type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="+91 98xxx xxxxx" autoComplete="off" /></label>
      {projects.length > 1 && (
        <label className="grid gap-1 text-[13px] font-medium">Project
          <Select value={f.project} onChange={(e) => setF({ ...f, project: e.target.value })}><option value="">Any / not sure</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
        </label>
      )}
      <label className="grid gap-1 text-[13px] font-medium">Note (optional)<Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Budget, preferred unit, visit date…" /></label>
      <input type="text" name="website" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} tabIndex={-1} autoComplete="off" aria-hidden="true" className="sr-only" />
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <Button type="submit" loading={busy} className="w-full">Register buyer</Button>
      <p className="text-[11px] text-subtle">The buyer’s details go only to this developer, to contact them about their projects.</p>
    </form>
  )
}
