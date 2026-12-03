'use client'
// components/settings/PartnerCreditForm.tsx — the channel-partner attribution window (7–180 days). The API checks
// the role again; credits already given keep their end date.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button, Field, Input } from '@/components/ui'
import { toast } from '@/components/ui/toast'
import { MAX_ATTRIBUTION_DAYS, MIN_ATTRIBUTION_DAYS } from '@/lib/partners/registration'

const PRESETS = [30, 45, 60, 90]

export function PartnerCreditForm({ orgId, initialDays }: { orgId: string; initialDays: number }) {
  const router = useRouter()
  const [days, setDays] = useState(String(initialDays))
  const [busy, setBusy] = useState(false)
  const n = Number(days)
  const valid = Number.isInteger(n) && n >= MIN_ATTRIBUTION_DAYS && n <= MAX_ATTRIBUTION_DAYS

  async function save() {
    setBusy(true)
    try {
      const res = await fetch('/api/settings/partners', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, attributionDays: n }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(out.error ?? 'Could not save.'); return }
      toast.success(`Partners are now credited for ${n} days.`, { description: 'Credits already given keep their end date.' })
      router.refresh()
    } catch { toast.error('Network error. Please try again.') } finally { setBusy(false) }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Common windows">
        {PRESETS.map((p) => (
          <Button key={p} size="sm" variant={n === p ? 'primary' : 'secondary'} onClick={() => setDays(String(p))}>{p} days</Button>
        ))}
      </div>
      <Field label="Attribution window (days)" hint={`Between ${MIN_ATTRIBUTION_DAYS} and ${MAX_ATTRIBUTION_DAYS}. The first partner to register a buyer keeps the credit this long; a later partner gets a conflict notice with the date of the earlier registration.`} error={valid ? undefined : `Enter ${MIN_ATTRIBUTION_DAYS}–${MAX_ATTRIBUTION_DAYS}.`}>
        <Input type="number" inputMode="numeric" min={MIN_ATTRIBUTION_DAYS} max={MAX_ATTRIBUTION_DAYS} value={days} onChange={(e) => setDays(e.target.value)} className="max-w-32" />
      </Field>
      <Button onClick={() => void save()} loading={busy} disabled={!valid || n === initialDays}>Save</Button>
    </div>
  )
}
