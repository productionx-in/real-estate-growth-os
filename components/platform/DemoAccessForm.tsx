'use client'
// components/platform/DemoAccessForm.tsx — on/off, demo e-mail and password, reset sample data (PUT/POST /api/platform/demo).
import { HintLine } from '@/components/ui'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Alert, Badge, Button, Card, CardContent, Field, Input } from '@/components/ui'
import { cn } from '@/lib/utils/cn'
import type { DemoStatus } from '@/lib/demo/showcase'
import { PASSWORD_HINT } from '@/lib/auth/password-policy'

async function call(method: 'PUT' | 'POST', body?: unknown): Promise<DemoStatus> {
  const res = await fetch('/api/platform/demo', { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.')
  return data as DemoStatus
}

export function DemoAccessForm({ initial }: { initial: DemoStatus }) {
  const router = useRouter()
  const [status, setStatus] = useState(initial)
  const [enabled, setEnabled] = useState(initial.enabled)
  const [email, setEmail] = useState(initial.email ?? '')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState<'save' | 'reset' | null>(null)
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)
  const isNew = !initial.email

  async function run(kind: 'save' | 'reset') {
    setBusy(kind); setMsg(null)
    try {
      const next = kind === 'save' ? await call('PUT', { enabled, email: email || null, password: password || null }) : await call('POST')
      setStatus(next); setPassword('')
      setMsg({ tone: 'success', text: kind === 'reset' ? 'Sample data reset.' : next.enabled ? 'Saved. The demo login is on.' : 'Saved. The demo login is off and signed out everywhere.' })
      router.refresh()
    } catch (e) { setMsg({ tone: 'danger', text: (e as Error).message }) } finally { setBusy(null) }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <Card className="rounded-2xl"><CardContent className="grid gap-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[15px] font-semibold">Demo login</p>
            <p className="text-[13px] text-muted">When off, the demo e-mail and password stop working at once.</p>
          </div>
          <button type="button" role="switch" aria-checked={enabled} aria-label="Demo login on or off" onClick={() => setEnabled(!enabled)}
            className={cn('relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors', enabled ? 'bg-brand' : 'bg-surface-sunken border border-default')}>
            <span className={cn('inline-block size-5 rounded-full bg-surface shadow transition-transform', enabled ? 'translate-x-6' : 'translate-x-1')} />
          </button>
        </div>
        <Field label="Demo e-mail"><Input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="demo@yourcompany.com" /></Field>
        <Field label={isNew ? 'Password' : 'New password (leave blank to keep the current one)'} hint={PASSWORD_HINT}>
          <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => run('save')} disabled={busy !== null}>{busy === 'save' ? 'Saving…' : 'Save'}</Button>
          <Button variant="secondary" disabled={busy !== null || !status.orgSlug}
            onClick={() => { if (window.confirm('Delete the demo workspace’s data and load fresh sample data? Visitors’ changes are lost.')) run('reset') }}>
            {busy === 'reset' ? 'Resetting…' : 'Reset sample data'}
          </Button>
        </div>
      </CardContent></Card>
      <Card className="rounded-2xl"><CardContent className="grid gap-3 p-5 text-[13px]">
        <div className="flex items-center gap-2"><span className="font-semibold">Status</span>{status.enabled ? <Badge tone="success">On</Badge> : <Badge tone="neutral">Off</Badge>}</div>
        {status.counts && <p className="text-muted">{status.counts.projects} projects · {status.counts.units} units · {status.counts.leads} leads</p>}
        <HintLine className="text-muted">Prospects sign in on the client sign-in page (/login) with the e-mail and password above. They work as a Sales manager in the demo workspace: leads, inventory, plot maps, calendar, reports and workflows — no settings, team, billing or integrations.</HintLine>
        <p className="text-muted">Saving also removes any authenticator a visitor set up, so the demo can’t be locked.</p>
      </CardContent></Card>
    </div>
  )
}
