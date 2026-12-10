'use client'
// components/walk-in/WalkInPanel.tsx — Project → Walk-in QR: make a code for the sales lounge, print the A5 poster, turn a
// code off, and see today's walk-ins. A code's link is shown once, right after it is made (only its hash is stored), so
// the QR and the poster are available then; to print again, make a new code and turn the old one off.
import { useCallback, useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Check, Copy, Download, Printer, QrCode, Trash2 } from 'lucide-react'
import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, Input } from '@/components/ui'

interface Link { id: string; label: string; created_at: string }
interface Today { id: string; scheduled_at: string; lead: { id: string; name: string } | null; agent: { full_name: string } | null }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

/** The A5 poster for the desk: project name, the QR, one line of instruction. Opens in its own window to print. */
function printPoster(project: string, qr: string, kioskUrl: string) {
  const w = window.open('', '_blank', 'width=720,height=900')
  if (!w) return
  w.document.write(`<!doctype html><title>Walk-in poster</title><style>
    @page{size:A5;margin:0}body{margin:0;font-family:system-ui,sans-serif;color:#14171F;text-align:center}
    .p{box-sizing:border-box;width:148mm;height:210mm;padding:16mm 12mm;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8mm}
    h1{font-size:26pt;margin:0;line-height:1.15}p{margin:0;font-size:13pt;color:#4a5160}img{width:84mm;height:84mm}small{font-size:9pt;color:#7a8190}
  </style><div class="p"><h1>Welcome to ${esc(project)}</h1><p>Scan to check in. Our team will be with you shortly.</p><img src="${qr}" alt="QR code to check in"><small>${esc(kioskUrl.replace(/^https?:\/\//, '').slice(0, 40))}… · RE by PX</small></div>`)
  w.document.close(); w.focus(); setTimeout(() => w.print(), 300)
}

export function WalkInPanel({ projectId, projectName, canManage }: { projectId: string; projectName: string; canManage: boolean }) {
  const [links, setLinks] = useState<Link[]>([])
  const [today, setToday] = useState<Today[]>([])
  const [label, setLabel] = useState('')
  const [fresh, setFresh] = useState<{ url: string; qr: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [tick, setTick] = useState(0)
  const load = useCallback(() => setTick((n) => n + 1), [])
  useEffect(() => {
    let live = true
    fetch(`/api/projects/${projectId}/walk-in`).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (live && d) { setLinks(d.links ?? []); setToday(d.today ?? []) }
    }).catch(() => {})
    return () => { live = false }
  }, [projectId, tick])

  async function make() {
    setBusy(true); setError(null); setCopied(false)
    const r = await fetch(`/api/projects/${projectId}/walk-in`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label: label || undefined }) })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) return setError(d.error ?? 'Could not make the QR code.')
    setFresh({ url: d.url, qr: await QRCode.toDataURL(d.url, { width: 640, margin: 2, errorCorrectionLevel: 'M' }) })
    setLabel(''); load()
  }
  async function revoke(id: string) {
    if (!window.confirm('Turn this QR code off? Anyone who scans a printed copy will see that it is not active.')) return
    const r = await fetch(`/api/projects/${projectId}/walk-in`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ linkId: id }) })
    if (!r.ok) return setError((await r.json().catch(() => ({}))).error ?? 'Could not turn it off.')
    setFresh(null); load()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><QrCode className="size-4 text-brand" aria-hidden /> Walk-in QR</CardTitle>
        <CardDescription>Visitors scan it at the sales lounge, give their name and number, and the on-duty salesperson is told. Add <code>?kiosk=1</code> to the link for a reception tablet.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Label for the new QR code" placeholder="Label, e.g. Main lounge" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} className="max-w-xs" />
            <Button onClick={make} disabled={busy}><QrCode aria-hidden /> {busy ? 'Making…' : 'Make a QR code'}</Button>
          </div>
        )}
        {fresh && (
          <div className="grid gap-4 rounded-xl border border-default bg-surface-sunken p-4 sm:grid-cols-[168px_1fr]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={fresh.qr} alt="QR code for walk-in check-in" width={160} height={160} className="rounded-lg border border-default bg-white" />
            <div className="space-y-2">
              <p className="text-[13px] text-muted">This link is shown once. Print the poster or download the QR now.</p>
              <code className="block truncate rounded-md bg-surface px-2 py-1.5 text-[12px]">{fresh.url}</code>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => printPoster(projectName, fresh.qr, fresh.url)}><Printer aria-hidden /> Print A5 poster</Button>
                <Button size="sm" variant="secondary" asChild><a href={fresh.qr} download="walk-in-qr.png"><Download aria-hidden /> Download QR</a></Button>
                <Button size="sm" variant="secondary" onClick={() => { void navigator.clipboard.writeText(fresh.url); setCopied(true) }}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? 'Copied' : 'Copy link'}</Button>
              </div>
            </div>
          </div>
        )}
        {links.length > 0 && (
          <ul className="divide-y divide-[var(--border)] rounded-lg border border-default">
            {links.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]">
                <span><span className="font-medium text-foreground">{l.label}</span> <span className="text-muted">· made {new Date(l.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span></span>
                {canManage && <Button size="sm" variant="ghost" onClick={() => revoke(l.id)} aria-label={`Turn off ${l.label}`}><Trash2 aria-hidden /> Turn off</Button>}
              </li>
            ))}
          </ul>
        )}
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-foreground">Today’s walk-ins</p>
          {today.length === 0 ? (
            <EmptyState icon={QrCode} title="No walk-ins yet today" description="Visitors who check in by QR appear here with the salesperson who was told." />
          ) : (
            <ul className="divide-y divide-[var(--border)] rounded-lg border border-default">
              {today.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]">
                  <span className="font-medium text-foreground">{t.lead?.name ?? 'Visitor'}</span>
                  <span className="text-muted">{t.agent?.full_name ?? 'Unassigned'} · {new Date(t.scheduled_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
