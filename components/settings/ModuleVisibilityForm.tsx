'use client'
// components/settings/ModuleVisibilityForm.tsx — Settings → Modules: owners and admins choose which modules their
// team sees (lib/settings/visibility.ts). Saved through /api/settings/workspace (owner/admin only, audited, and the
// dependency rule checked again on the server against the plan).
import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Alert, Badge, Button } from '@/components/ui'
import { HIDEABLE, MODULE_INFO, dependentsOf, visibilityProblem, type HideableModule } from '@/lib/settings/visibility'

export function ModuleVisibilityForm({ orgId, plan, initialHidden }: { orgId: string; plan: Record<string, boolean>; initialHidden: HideableModule[] }) {
  const router = useRouter()
  const [hidden, setHidden] = useState<HideableModule[]>(initialHidden)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const dirty = useMemo(() => [...hidden].sort().join() !== [...initialHidden].sort().join(), [hidden, initialHidden])
  const problem = visibilityProblem({ hidden }, plan)

  const toggle = (m: HideableModule, show: boolean) => { setSaved(false); setHidden((h) => (show ? h.filter((x) => x !== m) : [...h, m])) }
  async function save() {
    setBusy(true); setError(null)
    const res = await fetch('/api/settings/workspace', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, section: 'modules', value: { hidden } }) })
    const out = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) { setError(out.error ?? 'Couldn’t save. Please try again.'); return }
    setSaved(true); router.refresh()
  }

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-[var(--border)]">
        {HIDEABLE.map((m) => {
          const inPlan = plan[m] !== false
          const shown = inPlan && !hidden.includes(m)
          // A shown module that relies on this one keeps it shown (DEPENDS_ON).
          const usedBy = dependentsOf(m).filter((d) => plan[d] !== false && !hidden.includes(d))
          const locked = !inPlan || (shown && usedBy.length > 0)
          return (
            <li key={m} className="flex items-start justify-between gap-4 py-3">
              <span className="min-w-0 text-[13px] text-foreground">
                <span className="font-medium">{MODULE_INFO[m].label}</span>
                <span className="block text-[12px] text-muted">{MODULE_INFO[m].hides}</span>
                {inPlan && shown && usedBy.length > 0 && (
                  <span className="block text-[12px] text-subtle">Used by {usedBy.map((d) => MODULE_INFO[d].label).join(', ')}. Hide that first.</span>
                )}
              </span>
              {inPlan ? (
                <input type="checkbox" role="switch" className="mt-1 size-5 shrink-0 accent-[var(--brand)]" checked={shown} disabled={busy || locked}
                  onChange={(e) => toggle(m, e.target.checked)} aria-label={`Show ${MODULE_INFO[m].label}`} />
              ) : (
                <Badge tone="neutral" className="shrink-0">Not in your plan</Badge>
              )}
            </li>
          )
        })}
      </ul>
      {problem && <Alert tone="warning">{problem}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {saved && !dirty && <Alert tone="success">Saved. Your team’s menus update the next time a page loads.</Alert>}
      <div className="flex justify-end">
        <Button onClick={() => void save()} loading={busy} disabled={!dirty || !!problem}>Save</Button>
      </div>
    </div>
  )
}
