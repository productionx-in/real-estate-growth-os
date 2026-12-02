'use client'
// components/platform/PortalClient.tsx — the interactive parts of the internal portal (sales, support, staff).
// Every action calls a /api/platform route that checks the staff role and MFA again on the server.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Alert, Button, Field, Input, Select, Textarea } from '@/components/ui'
import { STAGE_LABEL } from '@/lib/platform/stages'

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error ?? 'Something went wrong.')
  return json
}

function useAction() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)
  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setMsg(null)
    try { await fn(); setMsg({ tone: 'success', text: ok }); router.refresh(); return true } catch (e) { setMsg({ tone: 'danger', text: (e as Error).message }); return false } finally { setBusy(false) }
  }
  return { busy, msg, run, router }
}


export function NewProspectForm() {
  const { busy, msg, run, router } = useAction()
  const [f, setF] = useState({ companyName: '', orgType: 'developer', city: '', source: 'outbound', contactName: '', contactEmail: '', contactPhone: '', notes: '' })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault()
      await run(async () => { const r = await send('/api/platform/sales', 'POST', { action: 'create', ...f }); router.push(`/platform/sales/${r.id}`) }, 'Prospect added.')
    }}>
      <Field label="Company" required><Input required minLength={2} value={f.companyName} onChange={set('companyName')} /></Field>
      <Field label="Type"><Select value={f.orgType} onChange={set('orgType')}><option value="developer">Developer / builder</option><option value="channel_partner">Channel partner agency</option></Select></Field>
      <Field label="City"><Input value={f.city} onChange={set('city')} /></Field>
      <Field label="Source"><Select value={f.source} onChange={set('source')}>{['website', 'referral', 'event', 'outbound', 'partner', 'other'].map((s) => <option key={s} value={s}>{s}</option>)}</Select></Field>
      <Field label="Contact name"><Input value={f.contactName} onChange={set('contactName')} /></Field>
      <Field label="Contact email"><Input type="email" value={f.contactEmail} onChange={set('contactEmail')} /></Field>
      <Field label="Contact phone"><Input type="tel" value={f.contactPhone} onChange={set('contactPhone')} /></Field>
      <Field label="Notes" className="sm:col-span-2"><Textarea value={f.notes} onChange={set('notes')} /></Field>
      <div className="sm:col-span-2 flex items-center gap-3"><Button type="submit" disabled={busy}>Add prospect</Button>{msg && <Alert tone={msg.tone}>{msg.text}</Alert>}</div>
    </form>
  )
}

export function ImportWebsiteButton() {
  const { busy, msg, run } = useAction()
  const [n, setN] = useState<number | null>(null)
  return (
    <div className="flex items-center gap-3">
      <Button variant="secondary" size="sm" disabled={busy} onClick={() => run(async () => { const r = await send('/api/platform/sales', 'POST', { action: 'import_website' }); setN(r.imported) }, 'Imported.')}>Import website requests</Button>
      {n !== null && <span className="text-[13px] text-muted">{n} new</span>}
      {msg?.tone === 'danger' && <span className="text-[13px] text-danger">{msg.text}</span>}
    </div>
  )
}

export function ProspectControls({ id, stage, ownerUserId, followUp, salesStaff, canAssignAnyone, me }: {
  id: string; stage: string; ownerUserId: string | null; followUp: string | null; salesStaff: { id: string; label: string }[]; canAssignAnyone: boolean; me: string
}) {
  const { busy, msg, run } = useAction()
  const [s, setS] = useState(stage)
  const [lost, setLost] = useState('')
  const [owner, setOwner] = useState(ownerUserId ?? '')
  const [fu, setFu] = useState(followUp ? followUp.slice(0, 16) : '')
  return (
    <form className="grid gap-3 sm:grid-cols-3" onSubmit={(e) => {
      e.preventDefault()
      run(() => send(`/api/platform/sales/${id}`, 'PATCH', {
        stage: s, lostReason: s === 'lost' ? lost : undefined, ownerUserId: owner === (ownerUserId ?? '') ? undefined : owner || null,
        nextFollowUpAt: fu ? new Date(fu).toISOString() : null,
      }), 'Saved.')
    }}>
      <Field label="Stage"><Select value={s} onChange={(e) => setS(e.target.value)}>{Object.entries(STAGE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
      <Field label="Owner">
        <Select value={owner} onChange={(e) => setOwner(e.target.value)} disabled={!canAssignAnyone && !!ownerUserId}>
          <option value="">Unassigned</option>
          {(canAssignAnyone ? salesStaff : salesStaff.filter((x) => x.id === me)).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
        </Select>
      </Field>
      <Field label="Next follow-up"><Input type="datetime-local" value={fu} onChange={(e) => setFu(e.target.value)} /></Field>
      {s === 'lost' && <Field label="Why was it lost?" className="sm:col-span-3"><Input required value={lost} onChange={(e) => setLost(e.target.value)} /></Field>}
      <div className="sm:col-span-3 flex items-center gap-3"><Button type="submit" size="sm" disabled={busy}>Save</Button>{msg && <span className={msg.tone === 'danger' ? 'text-[13px] text-danger' : 'text-[13px] text-success'}>{msg.text}</span>}</div>
    </form>
  )
}

export function ActivityForm({ id }: { id: string }) {
  const { busy, msg, run } = useAction()
  const [kind, setKind] = useState('call')
  const [body, setBody] = useState('')
  return (
    <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => send(`/api/platform/sales/${id}`, 'POST', { kind, body }), 'Logged.')) setBody('') }}>
      <div className="flex gap-2">
        <Select aria-label="Activity type" className="w-36" value={kind} onChange={(e) => setKind(e.target.value)}>{['call', 'email', 'meeting', 'note'].map((k) => <option key={k} value={k}>{k}</option>)}</Select>
        <Input aria-label="What happened" required value={body} onChange={(e) => setBody(e.target.value)} placeholder="What happened, and what is next" />
        <Button type="submit" size="sm" disabled={busy}>Log</Button>
      </div>
      {msg?.tone === 'danger' && <p className="text-[13px] text-danger">{msg.text}</p>}
    </form>
  )
}

export function CaseControls({ id, status, priority, assignee, supportStaff }: { id: string; status: string; priority: string; assignee: string | null; supportStaff: { id: string; label: string }[] }) {
  const { busy, msg, run } = useAction()
  const [f, setF] = useState({ status, priority, assignee: assignee ?? '' })
  return (
    <form className="grid gap-3 sm:grid-cols-4 items-end" onSubmit={(e) => { e.preventDefault(); run(() => send(`/api/platform/support/${id}`, 'PATCH', { status: f.status, priority: f.priority, assigneeUserId: f.assignee || null }), 'Saved.') }}>
      <Field label="Status"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{['open', 'in_progress', 'waiting_on_customer', 'resolved', 'closed'].map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}</Select></Field>
      <Field label="Priority"><Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{['low', 'normal', 'high', 'urgent'].map((s) => <option key={s} value={s}>{s}</option>)}</Select></Field>
      <Field label="Assignee"><Select value={f.assignee} onChange={(e) => setF({ ...f, assignee: e.target.value })}><option value="">Unassigned</option>{supportStaff.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select></Field>
      <div className="flex items-center gap-2"><Button type="submit" size="sm" disabled={busy}>Save</Button>{msg && <span className={msg.tone === 'danger' ? 'text-[13px] text-danger' : 'text-[13px] text-success'}>{msg.text}</span>}</div>
    </form>
  )
}

export function CaseReplyForm({ id }: { id: string }) {
  const { busy, msg, run } = useAction()
  const [body, setBody] = useState('')
  const [internal, setInternal] = useState(false)
  return (
    <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => send(`/api/platform/support/${id}`, 'POST', { body, internal }), internal ? 'Note added.' : 'Reply sent.')) setBody('') }}>
      <Textarea aria-label="Reply" required rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder={internal ? 'Internal note — the customer never sees this' : 'Reply to the customer'} />
      <div className="flex items-center gap-4">
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Internal note</label>
        <Button type="submit" size="sm" disabled={busy}>{internal ? 'Add note' : 'Send reply'}</Button>
        {msg?.tone === 'danger' && <span className="text-[13px] text-danger">{msg.text}</span>}
      </div>
    </form>
  )
}

const ROLE_OPTIONS = [['super_admin', 'Platform Owner'], ['platform_admin', 'Platform admin'], ['finance_admin', 'Finance'], ['sales_manager', 'Sales manager'], ['sales_rep', 'Sales executive'], ['support_agent', 'Support'], ['auditor', 'Auditor (read-only)']]

export function AddStaffForm() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('sales_rep')
  const [link, setLink] = useState<{ email: string; url: string } | null>(null)
  const [copied, setCopied] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg(null); setLink(null); setCopied(false)
    try {
      const r = await send('/api/platform/staff', 'POST', { email, role }) as { setupLink?: string | null; reissued?: boolean; emailed?: 'sent' | 'queued' | 'failed' | null }
      if (r.setupLink) setLink({ email, url: r.setupLink })
      setMsg({ tone: r.setupLink && r.emailed === 'failed' ? 'danger' : 'success', text: r.setupLink ? `${r.reissued ? 'They had not signed in yet, so a fresh setup link was issued. ' : 'Added. '}${inviteDelivery(r.emailed)}` : 'Added. They already have an RE account: they sign in at /staff with their existing password, then set up an authenticator app.' })
      setEmail(''); router.refresh()
    } catch (err) { setMsg({ tone: 'danger', text: (err as Error).message }) } finally { setBusy(false) }
  }
  async function copy() {
    if (!link) return
    try { await navigator.clipboard.writeText(link.url); setCopied(true) } catch { setCopied(false) }
  }
  return (
    <form className="grid gap-3 sm:grid-cols-[1fr_200px_auto] items-end" onSubmit={submit}>
      <Field label="Work email"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Role"><Select value={role} onChange={(e) => setRole(e.target.value)}>{ROLE_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
      <Button type="submit" disabled={busy}>{busy ? 'Adding…' : 'Add staff member'}</Button>
      {msg && <div className="sm:col-span-3"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      {link && (
        <div className="sm:col-span-3 grid gap-2 rounded-lg border border-border bg-surface-hover p-3">
          <p className="text-[13px] text-foreground">One-time setup link for <strong>{link.email}</strong>. Send it to them privately (not in a group chat). It works once and expires soon; if it does, add them again to get a new one.</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input readOnly aria-label="Setup link" value={link.url} onFocus={(e) => e.currentTarget.select()} className="font-mono text-[12px]" />
            <Button type="button" variant="secondary" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</Button>
          </div>
          <p className="text-[12px] text-muted">They open it, choose a password, then scan a QR code with an authenticator app. After that they sign in at /staff.</p>
        </div>
      )}
    </form>
  )
}

/** How the invitation e-mail went, in words for the owner. */
function inviteDelivery(emailed: 'sent' | 'queued' | 'failed' | null | undefined) {
  return emailed === 'sent' ? 'The invitation e-mail with their setup link has been sent.'
    : emailed === 'queued' ? 'The invitation e-mail is queued and will be retried automatically; you can also send them the link below.'
    : 'The invitation e-mail could not be sent (check Platform Admin → E-mail). Send them the link below privately.'
}

export function StaffControls({ id, role, active, self, founding = false, invited = false }: { id: string; role: string; active: boolean; self: boolean; founding?: boolean; invited?: boolean }) {
  const { busy, msg, run } = useAction()
  if (self) return <span className="text-[12px] text-subtle">You</span>
  return (
    <div className="flex flex-wrap items-center gap-2">
      {active && invited && (
        <Button size="sm" variant="secondary" disabled={busy}
          onClick={() => run(async () => { const r = await send(`/api/platform/staff/${id}/invite`, 'POST', {}) as { emailed?: 'sent' | 'queued' | 'failed' }; if (r.emailed === 'failed') throw new Error('The e-mail could not be sent. Check Platform Admin → E-mail, or remove and add them again to copy a link.') }, 'Invitation sent again with a fresh link.')}>
          Resend invite
        </Button>
      )}
      <Select aria-label="Role" className="h-9 w-44 text-[13px]" value={role} disabled={busy} onChange={(e) => run(() => send(`/api/platform/staff/${id}`, 'PATCH', { role: e.target.value }), 'Role changed.')}>
        {ROLE_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </Select>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(() => send(`/api/platform/staff/${id}`, 'PATCH', { active: !active }), active ? 'Deactivated.' : 'Reactivated.')}>{active ? 'Deactivate' : 'Reactivate'}</Button>
      {!active && founding && <span className="text-[12px] text-muted">Set up the platform — kept on record, no access</span>}
      {!active && !founding && (
        <Button size="sm" variant="danger" disabled={busy}
          onClick={() => { if (window.confirm('Remove this person from the staff list? Their RE account is kept.')) run(() => send(`/api/platform/staff/${id}`, 'DELETE', {}), 'Removed.') }}>
          Remove
        </Button>
      )}
      {msg?.tone === 'danger' && <span className="text-[12px] text-danger">{msg.text}</span>}
    </div>
  )
}

/** Link this prospect to a workspace that already exists (e.g. after the first one was deleted and a new one made). */
export function LinkWorkspaceForm({ id, workspaces }: { id: string; workspaces: { id: string; label: string }[] }) {
  const { busy, msg, run } = useAction()
  const [org, setOrg] = useState('')
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault()
      if (org) run(() => send(`/api/platform/sales/${id}`, 'PATCH', { linkedOrgId: org }), 'Linked.')
    }}>
      <Field label="Link an existing workspace">
        <Select value={org} onChange={(e) => setOrg(e.target.value)} className="min-w-56">
          <option value="">Choose a workspace</option>
          {workspaces.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
        </Select>
      </Field>
      <Button type="submit" variant="secondary" disabled={!org || busy}>Link</Button>
      {msg && <Alert tone={msg.tone} className="w-full">{msg.text}</Alert>}
    </form>
  )
}

