'use client'
// components/settings/ResearchConsentSwitch.tsx — Settings → Organisation: the workspace owner switches anonymised
// research sharing on or off. The server checks the owner role again and the database records the change in the
// workspace's audit log. Turning it off takes the workspace out of research immediately.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Switch } from '@/components/ui/switch'

export function ResearchConsentSwitch({ orgId, on }: { orgId: string; on: boolean }) {
  const router = useRouter()
  const [value, setValue] = useState(on)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const change = async (next: boolean) => {
    setBusy(true); setErr(null)
    try {
      const res = await fetch('/api/settings/research-consent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, on: next }) })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Could not save your choice. Please try again.')
      setValue(next); router.refresh()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="space-y-1.5">
      <Switch checked={value} disabled={busy} onChange={change} tone="success" label="Share anonymised lead data for research"
        description={value ? 'On. You can switch this off at any time.' : 'Off. Nothing from this workspace is shared.'} />
      {err && <p role="alert" className="text-[12px] text-danger">{err}</p>}
    </div>
  )
}
