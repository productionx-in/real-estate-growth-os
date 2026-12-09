'use client'
// components/plots/LiveMapPanel.tsx — step 4 (Live), above the map, for owners, admins and managers. No set-up tools:
//   * Public link: on/off, prices on/off, copy, new link; partner links / QR and website embedding behind "Share".
//   * Support / Manage: "Report block placement issue" (priority; the live map stays up while the RE team fixes it on a
//     new draft), "Request map update", "Request map removal" (the RE team archive it; it can be restored). Each sends a
//     ticket (POST /api/plot-maps/tickets) with your note; open ones show here with their status.
// The server checks every action (roles, add-on, map ownership); this only shows what the server will accept.
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Check, ChevronDown, Copy, Flag, LifeBuoy, Link2, Loader2, RefreshCw, Send, Trash2, Upload } from 'lucide-react'
import { Alert, Badge, Button, Field, Input, Textarea } from '@/components/ui'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { MapSharePanel } from '@/components/plots/MapSharePanel'
import type { LayoutSummary } from '@/lib/dal/plot-layouts'

type Kind = 'issue_report' | 'map_update' | 'removal'
export interface LiveTicket { id: string; kind: Kind; status: string; statusLabel: string; message: string; staffReply: string | null; createdAt: string }

const ASK: Record<Kind, { title: string; description: string; label: string; placeholder: string }> = {
  issue_report: {
    title: 'Report block placement issue', label: 'Which plots, and what is wrong?',
    description: 'The map stays live while the RE team fixes it on a new draft. You approve the fix before it replaces the live map.',
    placeholder: 'e.g. Plots 41–44 are shifted one block left; plot 52 is numbered 25.',
  },
  map_update: {
    title: 'Request map update', label: 'What should change?',
    description: 'A revised drawing, new plots, or a road change. The live map stays up until you approve the updated one.',
    placeholder: 'e.g. Phase 2 layout revised on 12 Nov — plots 120–160 re-cut.',
  },
  removal: {
    title: 'Request map removal', label: 'Why should it come down?',
    description: 'The RE team take the map and its public link down. It is archived, not deleted, and can be restored.',
    placeholder: 'e.g. Project sold out; please take the public map down.',
  },
}

const day = (iso: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(iso))

export function LiveMapPanel({ orgId, projectId, layout, tickets, onAddPhase, satellite }: {
  orgId: string; projectId: string; layout: LayoutSummary; tickets: LiveTicket[]
  /** Where "Add a map for another phase" goes (the upload card), or null when a set-up request is already open. */
  onAddPhase: string | null
  /** Pinning to the satellite map (owners and admins), rendered by the page. */
  satellite?: ReactNode
}) {
  const router = useRouter()
  const origin = useSyncExternalStore(() => () => {}, () => window.location.origin, () => '')
  const link = layout.shareToken ? `${origin}/m/${layout.shareToken}` : ''
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [asking, setAsking] = useState<Kind | null>(null)
  const [text, setText] = useState('')
  const [sites, setSites] = useState(layout.embedDomains.map((o) => o.replace(/^https:\/\//, '')).join('\n'))
  const openKinds = new Set(tickets.filter((t) => t.status === 'open' || t.status === 'in_progress').map((t) => t.kind))

  async function patch(body: Record<string, unknown>) {
    setBusy('patch'); setError(null)
    try {
      const res = await fetch(`/api/plot-layouts/${layout.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, ...body }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) setError(out.error ?? 'Could not save.'); else router.refresh()
    } catch { setError('Network error. Please try again.') } finally { setBusy(null) }
  }

  async function sendTicket() {
    if (!asking) return
    setBusy('ticket'); setError(null)
    try {
      const res = await fetch('/api/plot-maps/tickets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, projectId, layoutId: layout.id, kind: asking, message: text.trim() }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not send.'); return }
      setDone(`Sent to the RE team: ${ASK[asking].title.toLowerCase()}.`); setAsking(null); setText(''); router.refresh()
    } catch { setError('Network error. Please try again.') } finally { setBusy(null) }
  }

  return (
    <section aria-label="Live map" className="surface-raised space-y-3 rounded-2xl border border-default bg-surface p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Switch label="Public link for buyers" description="No login. Buyers see available, reserved and sold only." checked={layout.shareEnabled} disabled={!!busy} onChange={(v) => patch({ share: v })} />
        {layout.shareEnabled && <Switch size="sm" label="Show prices" checked={layout.showPrices} disabled={!!busy} onChange={(v) => patch({ showPrices: v })} />}
        <div className="ml-auto">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary"><LifeBuoy aria-hidden /> Support / Manage <ChevronDown aria-hidden /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={openKinds.has('issue_report')} onSelect={() => { setAsking('issue_report'); setText('') }}><Flag aria-hidden /> Report block placement issue</DropdownMenuItem>
              <DropdownMenuItem disabled={openKinds.has('map_update')} onSelect={() => { setAsking('map_update'); setText('') }}><RefreshCw aria-hidden /> Request map update</DropdownMenuItem>
              {onAddPhase && <DropdownMenuItem onSelect={() => router.push(onAddPhase)}><Upload aria-hidden /> Add a map for another phase</DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive disabled={openKinds.has('removal')} onSelect={() => { setAsking('removal'); setText('') }}><Trash2 aria-hidden /> Request map removal</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {done && <Alert tone="success">{done}</Alert>}

      {layout.shareEnabled && link && (
        <div className="flex flex-wrap items-center gap-2">
          <Input readOnly value={link} aria-label="Public link" className="min-w-0 basis-full sm:basis-auto sm:flex-1" onFocus={(e) => e.currentTarget.select()} />
          <Button size="sm" variant="secondary" onClick={() => { navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000) }}>
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => window.confirm('Issue a new link? The old one stops working at once.') && patch({ newLink: true })}><RefreshCw aria-hidden /> New link</Button>
          <a href={link} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 text-[12px] font-medium text-brand hover:underline"><Link2 aria-hidden className="size-3.5" /> Open</a>
        </div>
      )}
      {layout.shareEnabled && link && (
        <details className="rounded-xl border border-default px-3 py-2 text-[13px]">
          <summary className="flex min-h-9 cursor-pointer items-center font-medium">Partner links, QR code and website</summary>
          <div className="space-y-3 pt-2">
            <MapSharePanel orgId={orgId} layoutId={layout.id} link={link} />
            <div className="space-y-1.5 border-t border-default pt-2">
              <label htmlFor="embed-sites" className="block font-medium text-foreground">Show it on your website</label>
              <p className="text-[12px] text-muted">Only the websites listed here can embed the map (one per line, e.g. www.yoursite.com; up to 10).</p>
              <Textarea id="embed-sites" rows={2} value={sites} onChange={(e) => setSites(e.target.value)} disabled={!!busy} placeholder="www.yoursite.com" />
              <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => patch({ embedDomains: sites.split(/[\n,]/).map((x) => x.trim()).filter(Boolean) })}>Save websites</Button>
              {layout.embedDomains.length > 0 && (
                <Input readOnly aria-label="Embed code" className="font-mono text-[12px]" onFocus={(e) => e.currentTarget.select()}
                  value={`<iframe src="${link}?embed=1" width="100%" height="640" style="border:0" loading="lazy" title="Plot map"></iframe>`} />
              )}
            </div>
          </div>
        </details>
      )}
      {satellite}

      {tickets.length > 0 && (
        <ul aria-label="Your requests to the RE team" className="space-y-1.5 border-t border-default pt-3 text-[13px]">
          {tickets.map((t) => (
            <li key={t.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <Badge tone={t.status === 'resolved' ? 'success' : t.status === 'declined' ? 'neutral' : t.kind === 'issue_report' ? 'warning' : 'info'}>{t.statusLabel}</Badge>
              <span className="font-medium">{ASK[t.kind].title}</span>
              <span className="text-[12px] text-muted">{day(t.createdAt)}</span>
              {t.staffReply && <span className="w-full text-[12px] text-muted">RE team: {t.staffReply}</span>}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={!!asking} onOpenChange={(o) => { if (!o) setAsking(null) }}>
        {asking && (
          <DialogContent title={ASK[asking].title} description={ASK[asking].description}>
            <div className="space-y-3">
              <Field label={ASK[asking].label}><Textarea rows={4} maxLength={1000} autoFocus placeholder={ASK[asking].placeholder} value={text} onChange={(e) => setText(e.target.value)} /></Field>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" onClick={() => setAsking(null)} disabled={!!busy}>Back</Button>
                <Button variant={asking === 'removal' ? 'danger' : 'primary'} onClick={sendTicket} disabled={!!busy || text.trim().length < 3}>
                  {busy === 'ticket' ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Send to RE Team
                </Button>
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </section>
  )
}
