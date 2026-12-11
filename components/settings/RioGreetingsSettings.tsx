'use client'
// components/settings/RioGreetingsSettings.tsx — Rio's welcome and daily greeting (Settings → Profile). Everyone can switch
// greetings off for themselves; owners and admins can also switch them off for the whole workspace. The server decides who
// may change what (app/api/rio/preferences); the switches only reflect it.
import * as React from 'react'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toast'

interface Prefs { moments: boolean; daily: boolean; celebrations: boolean; nudges: boolean; muted: boolean; nudgesMuted: boolean; canAdmin: boolean; pipeline: boolean }

export function RioGreetingsSettings({ orgId }: { orgId: string }) {
  const [p, setP] = React.useState<Prefs | null>(null)
  const [busy, setBusy] = React.useState(false)
  React.useEffect(() => {
    let live = true
    fetch(`/api/rio/preferences?orgId=${encodeURIComponent(orgId)}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (live && d) setP(d as Prefs) }).catch(() => {})
    return () => { live = false }
  }, [orgId])
  if (!p) return <p className="text-[13px] text-muted">Loading…</p>

  async function save(patch: Partial<Pick<Prefs, 'moments' | 'daily' | 'celebrations' | 'nudges' | 'muted' | 'nudgesMuted'>>) {
    if (!p) return
    const before = p
    setP({ ...p, ...patch }); setBusy(true)
    try {
      const res = await fetch('/api/rio/preferences', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, ...patch }) })
      if (!res.ok) throw new Error()
    } catch { setP(before); toast.error('Could not save that. Please try again.') } finally { setBusy(false) }
  }

  return (
    <div className="space-y-3">
      <Switch checked={!p.muted} disabled={busy} onChange={(on) => save({ muted: !on })} label="Show me Rio’s greetings"
        description="A short welcome when you are new, and a hello once a day. Rio’s help bubble stays available either way." />
      {p.pipeline && <Switch checked={!p.nudgesMuted} disabled={busy || p.muted} onChange={(on) => save({ nudgesMuted: !on })} label="Show target progress and reminders"
        description="A short card when you pass 50%, 75% and 90% of a target, and when a follow-up or site visit is due. Your own numbers only." />}
      {p.canAdmin && (
        <div className="space-y-3 border-t border-default pt-3">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">For everyone in this workspace</p>
          <Switch checked={p.moments} disabled={busy} onChange={(on) => save({ moments: on })} label="Rio greetings" description="Off hides every greeting for the whole workspace." />
          <Switch checked={p.daily} disabled={busy || !p.moments} onChange={(on) => save({ daily: on })} label="Daily hello" description="The short hello once a day. Welcome messages for new people stay on." />
          <Switch checked={p.celebrations} disabled={busy || !p.moments} onChange={(on) => save({ celebrations: on })} label="Achievement celebrations" description="A celebration when someone unlocks an achievement. It only ever shows what the database recorded." />
          <Switch checked={p.nudges} disabled={busy || !p.moments} onChange={(on) => save({ nudges: on })} label="Target progress and reminders" description="Cards at 50%, 75% and 90% of a person’s own target, and for follow-ups and site visits that are due." />
        </div>
      )}
    </div>
  )
}
