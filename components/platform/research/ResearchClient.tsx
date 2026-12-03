'use client'
// components/platform/research/ResearchClient.tsx — Console → Research & client data: the filter toolbar (filters
// live in the URL, so the table, the page links and "Export CSV" all use the same filters and sort), the Platform
// Owner's agreement form, and the research-access switches on Console → Staff. Every action is checked again on the
// server (lib/dal/research.ts).
import { useState, useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Search, X } from 'lucide-react'
import { MultiFilterPill, SingleFilterPill } from '@/components/ui/filter-pill'
import { Button, Input } from '@/components/ui'
import { Switch } from '@/components/ui/switch'
import {
  AREA_BANDS, BUDGET_BANDS, CLIENT_TYPES, LEAD_SOURCES, PROPERTY_TYPES, RESPONSE_BANDS, SITE_VISITS, STAGES,
} from '@/lib/research/schema'

type Labels = Record<string, string>
const keys = (o: Labels) => Object.keys(o)

function useParamsState() {
  const router = useRouter(), pathname = usePathname(), sp = useSearchParams()
  const [pending, start] = useTransition()
  const list = (k: string) => (sp.get(k) ? sp.get(k)!.split(',') : undefined)
  const set = (changes: Record<string, string | string[] | undefined>) => {
    const next = new URLSearchParams(sp.toString())
    for (const [k, v] of Object.entries(changes)) {
      const val = Array.isArray(v) ? v.join(',') : v
      if (val) next.set(k, val); else next.delete(k)
    }
    next.delete('page')
    start(() => router.push(`${pathname}?${next.toString()}`, { scroll: false }))
  }
  return { sp, list, set, pending }
}

function TextFilter({ name, label, value, onApply }: { name: string; label: string; value: string; onApply: (v: string) => void }) {
  const [v, setV] = useState(value)
  return (
    <form className="relative" onSubmit={(e) => { e.preventDefault(); onApply(v.trim()) }}>
      <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtle" />
      <Input name={name} aria-label={label} placeholder={label} value={v} maxLength={80} onChange={(e) => setV(e.target.value)}
        onBlur={() => v.trim() !== value && onApply(v.trim())} className="h-9 w-40 rounded-full pl-8 text-[12px] sm:h-8" />
    </form>
  )
}

export function LeadToolbar({ clients }: { clients: { id: string; name: string }[] }) {
  const { sp, list, set, pending } = useParamsState()
  const multi = (k: string, label: string, labels: Labels) => (
    <MultiFilterPill label={label} options={keys(labels)} labels={labels} value={list(k)} onChange={(v) => set({ [k]: v })} />
  )
  const active = ['clientType', 'org', 'source', 'propertyType', 'configuration', 'areaBand', 'budgetBand', 'facing', 'corridor', 'stage', 'response', 'siteVisit', 'from', 'to'].some((k) => sp.get(k))
  return (
    <div role="toolbar" aria-label="Research filters" aria-busy={pending} className="flex flex-wrap items-center gap-2">
      {multi('clientType', 'Client type', CLIENT_TYPES)}
      <SingleFilterPill label="Any client" options={clients.map((c) => ({ id: c.id, label: c.name }))} value={sp.get('org') ?? undefined} onChange={(v) => set({ org: v })} />
      {multi('source', 'Lead source', LEAD_SOURCES)}
      {multi('propertyType', 'Property type', PROPERTY_TYPES)}
      <TextFilter key={`c${sp.get('configuration') ?? ''}`} name="configuration" label="BHK (e.g. 3BHK)" value={sp.get('configuration') ?? ''} onApply={(v) => set({ configuration: v })} />
      {multi('areaBand', 'Area', AREA_BANDS)}
      {multi('budgetBand', 'Budget', BUDGET_BANDS)}
      <TextFilter key={`f${sp.get('facing') ?? ''}`} name="facing" label="Facing" value={sp.get('facing') ?? ''} onApply={(v) => set({ facing: v })} />
      <TextFilter key={`k${sp.get('corridor') ?? ''}`} name="corridor" label="Corridor or city" value={sp.get('corridor') ?? ''} onApply={(v) => set({ corridor: v })} />
      {multi('stage', 'Stage', STAGES)}
      {multi('response', 'First response', RESPONSE_BANDS)}
      {multi('siteVisit', 'Site visit', SITE_VISITS)}
      <label className="inline-flex items-center gap-1.5 text-[12px] text-muted">From
        <Input type="date" aria-label="Created from" value={sp.get('from') ?? ''} onChange={(e) => set({ from: e.target.value })} className="h-9 w-[9.5rem] rounded-full text-[12px] sm:h-8" />
      </label>
      <label className="inline-flex items-center gap-1.5 text-[12px] text-muted">to
        <Input type="date" aria-label="Created to" value={sp.get('to') ?? ''} onChange={(e) => set({ to: e.target.value })} className="h-9 w-[9.5rem] rounded-full text-[12px] sm:h-8" />
      </label>
      {active && (
        <Button type="button" size="sm" variant="ghost" onClick={() => set(Object.fromEntries(['clientType', 'org', 'source', 'propertyType', 'configuration', 'areaBand', 'budgetBand', 'facing', 'corridor', 'stage', 'response', 'siteVisit', 'from', 'to'].map((k) => [k, undefined])))}>
          <X aria-hidden /> Clear filters
        </Button>
      )}
    </div>
  )
}

export function ClientToolbar() {
  const { sp, list, set, pending } = useParamsState()
  const research = { active: 'Sharing research data', pending: 'Half set up', off: 'Not sharing' } as const
  return (
    <div role="toolbar" aria-label="Client filters" aria-busy={pending} className="flex flex-wrap items-center gap-2">
      <TextFilter key={`q${sp.get('q') ?? ''}`} name="q" label="Company, city or owner" value={sp.get('q') ?? ''} onApply={(v) => set({ q: v })} />
      <MultiFilterPill label="Client type" options={keys(CLIENT_TYPES)} labels={CLIENT_TYPES} value={list('clientType')} onChange={(v) => set({ clientType: v })} />
      <SingleFilterPill label="Any research status" options={Object.entries(research).map(([id, label]) => ({ id, label }))} value={sp.get('research') ?? undefined} onChange={(v) => set({ research: v })} />
    </div>
  )
}

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error ?? 'Something went wrong.')
  return json
}

/** Platform Owner: record or clear the signed research agreement for one workspace. */
export function AgreementForm({ orgId, current }: { orgId: string; current: string | null }) {
  const router = useRouter()
  const [ref, setRef] = useState(current ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const save = async (value: string | null) => {
    setBusy(true); setErr(null)
    try { await post('/api/platform/research/agreement', { orgId, ref: value }); router.refresh() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <form className="flex flex-wrap items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); save(ref.trim() || null) }}>
      <Input aria-label="Agreement reference" placeholder="Agreement ref." value={ref} maxLength={120} onChange={(e) => setRef(e.target.value)} className="h-8 w-36 text-[12px]" />
      <Button type="submit" size="sm" variant="secondary" disabled={busy || ref.trim() === (current ?? '') || (ref.trim().length > 0 && ref.trim().length < 3)}>Save</Button>
      {current && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm('Clear the agreement? This workspace leaves research data at once.')) { setRef(''); save(null) } }}>Clear</Button>}
      {err && <span role="alert" className="w-full text-[12px] text-danger">{err}</span>}
    </form>
  )
}

/** Console → Staff: the Platform Owner gives or takes away research access per person. */
export function ResearchAccessSwitches({ userId, view, exp, disabled }: { userId: string; view: boolean; exp: boolean; disabled?: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const toggle = async (capability: 'researchDataView' | 'researchDataExport', on: boolean) => {
    setBusy(true); setErr(null)
    try { await post('/api/platform/staff/research-access', { userId, capability, on }); router.refresh() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Switch size="sm" checked={view} disabled={disabled || busy} onChange={(on) => toggle('researchDataView', on)} label="View" />
      <Switch size="sm" checked={exp} disabled={disabled || busy || !view} onChange={(on) => toggle('researchDataExport', on)} label="Export" />
      {err && <span role="alert" className="text-[12px] text-danger">{err}</span>}
    </div>
  )
}
