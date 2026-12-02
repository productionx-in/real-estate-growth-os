'use client'
// components/partners/BrokerRegisterForm.tsx — the 10-second buyer registration on a partner's no-login link. Every
// attempt returns a timestamped receipt: credited, already yours, or a conflict with an earlier partner's credit
// (shown with its date, never the other partner's name). Nothing is overwritten silently.
import { useState } from 'react'
import { CheckCircle2, Copy, Info, TriangleAlert } from 'lucide-react'
import { Alert, Button, Input, Select, Textarea } from '@/components/ui'
import { formatIst, normalizeIndianMobile, receiptMessage, type ClaimOutcome } from '@/lib/partners/registration'

interface Receipt { number: string; registeredAt: string; creditedAt: string | null; lockedUntil: string | null; project: string | null; phoneLast4: string }
interface Result { outcome: ClaimOutcome; buyerName: string; receipt: Receipt }

const TONE: Record<ClaimOutcome, { label: string; className: string; Icon: typeof CheckCircle2 }> = {
  credited: { label: 'Registered to you', className: 'border-success bg-success-bg text-success', Icon: CheckCircle2 },
  already_yours: { label: 'Already registered by you', className: 'border-info bg-info-bg text-info', Icon: Info },
  conflict: { label: 'Registered earlier by another partner', className: 'border-warning bg-warning-bg text-warning', Icon: TriangleAlert },
}

export function receiptText(r: Result, firmName: string) {
  return [
    `Registration receipt ${r.receipt.number}`,
    `Partner: ${firmName}`,
    `Buyer: ${r.buyerName} (phone ending ${r.receipt.phoneLast4})`,
    r.receipt.project ? `Project: ${r.receipt.project}` : null,
    `Submitted: ${formatIst(r.receipt.registeredAt)} IST`,
    receiptMessage({ outcome: r.outcome, buyerName: r.buyerName, creditedAt: r.receipt.creditedAt, lockedUntil: r.receipt.lockedUntil }, formatIst),
  ].filter(Boolean).join('\n')
}

export function BrokerRegisterForm({ code, firmName, projects, days }: { code: string; firmName: string; projects: { id: string; name: string }[]; days: number }) {
  const [f, setF] = useState({ name: '', phone: '', project: projects.length === 1 ? projects[0].id : '', note: '', website: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [copied, setCopied] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!normalizeIndianMobile(f.phone)) { setError('Enter the buyer’s 10-digit Indian mobile number.'); return }
    setBusy(true); setError(null); setResult(null); setCopied(false)
    try {
      const res = await fetch(`/api/public/broker/${code}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: f.name, phone: f.phone, project: f.project || null, note: f.note || undefined, website: f.website || undefined }) }).catch(() => null)
      const out = res ? await res.json().catch(() => ({})) : {}
      if (!res?.ok || !out.receipt) { setError(out.error ?? 'Could not register. Please try again.'); return }
      setResult({ outcome: out.status, buyerName: f.name.trim(), receipt: out.receipt })
      setF({ ...f, name: '', phone: '', note: '' })
    } finally { setBusy(false) }
  }

  async function copyReceipt() {
    if (!result) return
    try { await navigator.clipboard.writeText(receiptText(result, firmName)); setCopied(true) } catch { setCopied(false) }
  }

  const tone = result ? TONE[result.outcome] : null
  return (
    <div className="space-y-4">
      {result && tone && (
        <section aria-live="polite" className={`surface-raised space-y-2 rounded-2xl border p-4 ${tone.className}`}>
          <p className="flex items-center gap-2 text-[14px] font-semibold"><tone.Icon aria-hidden className="size-4" />{tone.label}</p>
          <p className="text-[13px] text-foreground">{receiptMessage({ outcome: result.outcome, buyerName: result.buyerName, creditedAt: result.receipt.creditedAt, lockedUntil: result.receipt.lockedUntil }, formatIst)}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px] text-muted">
            <dt>Receipt</dt><dd className="tabular font-semibold text-foreground">{result.receipt.number}</dd>
            <dt>Submitted</dt><dd className="tabular">{formatIst(result.receipt.registeredAt)} IST</dd>
            <dt>Buyer</dt><dd>{result.buyerName} · phone ending {result.receipt.phoneLast4}</dd>
            {result.receipt.project && <><dt>Project</dt><dd>{result.receipt.project}</dd></>}
          </dl>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button size="sm" variant="secondary" onClick={() => void copyReceipt()}><Copy aria-hidden /> {copied ? 'Copied' : 'Copy receipt'}</Button>
            <a className="inline-flex min-h-9 items-center rounded-lg px-3 text-[13px] font-medium text-brand hover:underline" href={`https://wa.me/?text=${encodeURIComponent(receiptText(result, firmName))}`} target="_blank" rel="noopener noreferrer">Save to WhatsApp</a>
          </div>
        </section>
      )}
      <form onSubmit={submit} className="surface-raised space-y-3 rounded-2xl border border-default bg-surface p-5">
        <label className="grid gap-1 text-[13px] font-medium">Buyer’s name<Input required minLength={2} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="off" /></label>
        <label className="grid gap-1 text-[13px] font-medium">Buyer’s mobile<Input required type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="+91 98xxx xxxxx" autoComplete="off" /></label>
        {projects.length > 1 && (
          <label className="grid gap-1 text-[13px] font-medium">Project
            <Select value={f.project} onChange={(e) => setF({ ...f, project: e.target.value })}><option value="">Any / not sure</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
          </label>
        )}
        <label className="grid gap-1 text-[13px] font-medium">Note (optional)<Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Budget, preferred unit, visit date…" /></label>
        <input type="text" name="website" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} tabIndex={-1} autoComplete="off" aria-hidden="true" className="sr-only" />
        {error && <Alert tone="danger">{error}</Alert>}
        <Button type="submit" loading={busy} className="w-full">Register buyer</Button>
        <p className="text-[11px] text-subtle">The first partner to register a buyer is credited for {days} days. Each registration gets a timestamped receipt. The buyer’s details go only to this developer, to contact them about their projects.</p>
      </form>
    </div>
  )
}
