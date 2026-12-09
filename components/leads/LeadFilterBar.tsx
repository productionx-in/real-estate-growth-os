'use client'
// components/leads/LeadFilterBar.tsx
// Filters for the leads list and board. Every change is written to the URL, so a filtered list can be
// bookmarked, shared or saved as a view. The server re-validates and applies them (lib/leads/view-filters).
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Search, X } from 'lucide-react'
import { Button, Input } from '@/components/ui'
import { MultiFilterPill, SingleFilterPill } from '@/components/ui/filter-pill'
import { LeadDateFilter } from './LeadDateFilter'
import { STATUS_LABELS, STATUS_ORDER } from '@/lib/leads/transitions'
import {
  FOCI, PRIORITIES, SOURCES, SOURCE_LABELS, isEmpty, toLeadSearch,
  type Layout, type LeadFilters,
} from '@/lib/leads/view-filters'

export interface FilterOption { id: string; label: string }

const PRIORITY_LABELS = { high: 'High', medium: 'Medium', low: 'Low' } as const

export function LeadFilterBar({ orgSlug, filters, layout, viewId, projects, members, canFilterAssignee, tags = [] }: {
  orgSlug: string
  filters: LeadFilters
  layout: Layout
  viewId: string | null
  projects: FilterOption[]
  /** Tags used in this workspace, most used first. */
  tags?: string[]
  members: FilterOption[]
  /** Sales executives only ever see their own leads, so they get no "assigned to" filter. */
  canFilterAssignee: boolean
}) {
  const router = useRouter()
  const [q, setQ] = useState(filters.q ?? '')
  // When the URL's search changes (back button, a saved view), show it in the box.
  const [urlQ, setUrlQ] = useState(filters.q)
  if (urlQ !== filters.q) { setUrlQ(filters.q); setQ(filters.q ?? '') }

  function apply(patch: Partial<LeadFilters>) {
    const next: LeadFilters = { ...filters, ...patch }
    for (const k of Object.keys(patch) as (keyof LeadFilters)[]) if (patch[k] === undefined) delete next[k]
    router.push(`/${orgSlug}/leads${toLeadSearch(next, { layout, viewId })}`)
  }

  // Search as you type, after a short pause.
  useEffect(() => {
    const trimmed = q.trim()
    if (trimmed === (filters.q ?? '')) return
    if (trimmed.length === 1) return
    const t = setTimeout(() => apply({ q: trimmed || undefined }), 400)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- apply reads the latest filters on each render
  }, [q])

  // Every filter is the same pill (components/ui/filter-pill.tsx): label when unset, the choice when set.
  const select = (value: string | undefined, onChange: (v: string | undefined) => void, label: string, options: FilterOption[]) => (
    <SingleFilterPill label={label} value={value} onChange={onChange} options={options} />
  )

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <div className="relative w-full sm:w-60">
        <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtle" />
        <Input
          type="search"
          aria-label="Search leads by name, phone or email"
          placeholder="Name, phone or email"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') apply({ q: q.trim() || undefined }) }}
          className="h-9 rounded-full pl-8 text-[12px] sm:h-8"
        />
      </div>

      <MultiFilterPill label="Status" options={STATUS_ORDER} labels={STATUS_LABELS} value={filters.status} onChange={(v) => apply({ status: v })} />
      <MultiFilterPill label="Source" options={SOURCES} labels={SOURCE_LABELS} value={filters.source} onChange={(v) => apply({ source: v })} />
      <MultiFilterPill label="Priority" options={PRIORITIES} labels={PRIORITY_LABELS} value={filters.priority} onChange={(v) => apply({ priority: v })} />
      {projects.length > 0 && select(filters.project, (v) => apply({ project: v }), 'Any project', projects)}
      {tags.length > 0 && select(filters.tag, (v) => apply({ tag: v }), 'Any tag', tags.map((t) => ({ id: t, label: t })))}
      {canFilterAssignee && select(filters.assignee, (v) => apply({ assignee: v }), 'Anyone', [
        { id: 'me', label: 'Assigned to me' }, { id: 'none', label: 'Unassigned' }, ...members,
      ])}
      <LeadDateFilter value={{ created: filters.created, from: filters.from, to: filters.to }}
        onChange={(d) => apply({ created: d.created, from: d.from, to: d.to })} />
      {select(filters.focus, (v) => apply({ focus: v as LeadFilters['focus'] }), 'Needs attention',
        Object.entries(FOCI).map(([id, label]) => ({ id, label })))}

      {!isEmpty(filters) && (
        <Button size="sm" variant="ghost" onClick={() => router.push(`/${orgSlug}/leads${toLeadSearch({}, { layout, viewId })}`)}>
          <X aria-hidden /> Clear filters
        </Button>
      )}
    </div>
  )
}
