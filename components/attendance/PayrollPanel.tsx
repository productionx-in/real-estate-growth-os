'use client'
// Payroll settings and export for owners and admins: choose Keka or Zoho People, how people are identified, the
// time zone, whether signed webhook events are sent, and download approved attendance as CSV or XLSX.
import { useState } from 'react'
import { Download } from 'lucide-react'
import { Alert, Button, Card, Field, Select } from '@/components/ui'
import { Switch } from '@/components/ui/switch'
import type { PayrollConfig } from '@/lib/attendance/payroll'

export function PayrollPanel({ orgId, initial }: { orgId: string; initial: PayrollConfig }) {
  const [cfg, setCfg] = useState<PayrollConfig>(initial)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)
  const [markQueued, setMarkQueued] = useState(true)

  async function save() {
    setBusy(true); setMsg(null)
    const res = await fetch('/api/attendance/payroll', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, provider: cfg.provider, webhookEnabled: cfg.webhookEnabled, employeeIdField: cfg.employeeIdField, timezone: cfg.timezone }) })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return setMsg({ tone: 'danger', text: j.error ?? 'Could not save.' })
    setCfg(j.config); setMsg({ tone: 'success', text: 'Saved.' })
  }

  const href = (format: 'csv' | 'xlsx') => `/api/attendance/export?orgId=${orgId}&format=${format}&markQueued=${markQueued ? 1 : 0}`

  return (
    <div className="space-y-4">
      <Card className="space-y-4 p-4">
        <h2 className="text-[13px] font-semibold text-foreground">Payroll</h2>
        <Field label="Payroll system" hint="Sets the column layout of the export.">
          <Select value={cfg.provider} onChange={(e) => setCfg({ ...cfg, provider: e.target.value as PayrollConfig['provider'] })}>
            <option value="none">Not set</option><option value="keka">Keka</option><option value="zoho_people">Zoho People</option>
          </Select>
        </Field>
        <Field label="Identify people by"><Select value={cfg.employeeIdField} onChange={(e) => setCfg({ ...cfg, employeeIdField: e.target.value as PayrollConfig['employeeIdField'] })}><option value="email">Email</option><option value="phone">Phone</option></Select></Field>
        <Field label="Time zone" hint="Used for dates and times in the file."><Select value={cfg.timezone} onChange={(e) => setCfg({ ...cfg, timezone: e.target.value })}>{['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York'].map((z) => <option key={z} value={z}>{z}</option>)}</Select></Field>
        <Switch checked={cfg.webhookEnabled} onChange={(v) => setCfg({ ...cfg, webhookEnabled: v })} label="Send signed webhook events" description="attendance.approved and attendance.reverted go to your workspace webhooks (Settings → Integrations)." />
        <Button className="min-h-11" loading={busy} onClick={save}>Save settings</Button>
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      </Card>

      <Card className="space-y-3 p-4">
        <h2 className="text-[13px] font-semibold text-foreground">Export approved attendance</h2>
        <p className="text-[12px] text-muted">Only approved, checked-out records are included. Pending and rejected attendance never leaves RE.</p>
        <label className="flex min-h-11 items-center gap-2 text-[13px] text-foreground"><input type="checkbox" className="size-4" checked={markQueued} onChange={(e) => setMarkQueued(e.target.checked)} />Mark exported records as queued for payroll</label>
        {cfg.provider === 'none' ? <Alert tone="info">Choose and save a payroll system first.</Alert> : (
          <div className="flex flex-wrap gap-2">
            <a href={href('csv')} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-default bg-surface px-4 text-[13px] font-medium text-foreground hover:bg-surface-hover"><Download aria-hidden className="size-4" />Download CSV</a>
            <a href={href('xlsx')} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-default bg-surface px-4 text-[13px] font-medium text-foreground hover:bg-surface-hover"><Download aria-hidden className="size-4" />Download XLSX</a>
          </div>
        )}
      </Card>
    </div>
  )
}
