// app/platform/projects/page.tsx — Projects & plot maps control: per workspace, how many projects are in each stage,
// how many units they hold, the Interactive Plot Map add-on state, and the project lifecycle events of the last 30
// days (created, completed, deleted, delete refused, category changed). Metadata only: no units, prices or buyers.
import { Map as MapIcon } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { getConsoleAccess } from '@/lib/auth/platform'
import { can, type StaffRole } from '@/lib/platform/portal'
import { createServiceClient } from '@/lib/supabase/server'
import { Alert, Badge, EmptyState } from '@/components/ui'
import { PlotMapTabs } from '@/components/platform/PlotMapTabs'
import { FilterTabs, PageHeader, TableCard, Td, Th } from '@/components/platform/ConsoleUI'

export const metadata: Metadata = { title: 'Plot Maps' }
export const dynamic = 'force-dynamic'

const STAGES = ['planning', 'pre_launch', 'launched', 'ongoing', 'completed'] as const
const STAGE_LABEL: Record<string, string> = { planning: 'Planning', pre_launch: 'Pre-launch', launched: 'Launched', ongoing: 'Ongoing', completed: 'Completed' }
const EVENT: Record<string, { label: string; tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral' }> = {
  'project.created': { label: 'Created', tone: 'success' }, 'project.completed': { label: 'Completed', tone: 'info' },
  'project.deleted': { label: 'Deleted', tone: 'danger' }, 'project.delete_blocked': { label: 'Delete refused', tone: 'warning' },
  'project.category_changed': { label: 'Category changed', tone: 'neutral' },
}
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
const when = (iso: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso))

export default async function ProjectsControlPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  if (!can(access.role as StaffRole, 'projectsControl')) return <Alert tone="warning">Only the Platform Owner, platform admins, support and auditors see project lifecycle.</Alert>
  const { show = 'workspaces' } = await searchParams
  const db = createServiceClient()
  const since = daysAgo(30)
  const [{ data: projects }, { data: units }, { data: addons }, { data: orgs }, { data: events }] = await Promise.all([
    db.from('projects').select('id, org_id, status'),
    db.from('inventory_items').select('org_id'),
    db.from('project_addons').select('org_id, status').eq('addon', 'plot_maps'),
    db.from('organisations').select('id, name'),
    db.from('org_audit_logs').select('org_id, action, created_at, metadata').like('action', 'project.%').gte('created_at', since).order('created_at', { ascending: false }).limit(200),
  ])
  const orgName = new Map((orgs ?? []).map((o) => [o.id as string, o.name as string]))
  type Row = { orgId: string; stages: Record<string, number>; total: number; units: number; maps: Record<string, number> }
  const rows = new Map<string, Row>()
  const row = (orgId: string) => rows.get(orgId) ?? (rows.set(orgId, { orgId, stages: {}, total: 0, units: 0, maps: {} }), rows.get(orgId)!)
  for (const p of projects ?? []) { const r = row(p.org_id); r.total++; r.stages[p.status] = (r.stages[p.status] ?? 0) + 1 }
  for (const u of units ?? []) if (rows.has(u.org_id)) row(u.org_id).units++
  for (const a of addons ?? []) { const r = row(a.org_id); r.maps[a.status] = (r.maps[a.status] ?? 0) + 1 }
  const list = [...rows.values()].sort((a, b) => b.total - a.total)
  const refused = (events ?? []).filter((e) => e.action === 'project.delete_blocked').length

  return (
    <div className="space-y-5">
      <PageHeader title="Plot Maps" description={`${(projects ?? []).length} projects in ${list.length} workspaces. Lifecycle of the last 30 days: ${(events ?? []).length} events${refused ? `, ${refused} delete${refused === 1 ? '' : 's'} refused` : ''}. Counts and statuses only.`} />
      <PlotMapTabs active="projects" canQueue={can(access.role as StaffRole, 'plotMapSetup')} />
      <FilterTabs label="View" tabs={[
        { href: '/platform/projects', label: 'By workspace', count: list.length, active: show !== 'events' },
        { href: '/platform/projects?show=events', label: 'Lifecycle events', count: (events ?? []).length, active: show === 'events' },
      ]} />
      {show === 'events' ? (
        (events ?? []).length === 0 ? <p className="text-[13px] text-muted">No project changes in the last 30 days.</p> : (
          <TableCard minWidth={720}>
            <thead><tr><Th>When</Th><Th>Workspace</Th><Th>Event</Th><Th>Project</Th><Th>Detail</Th></tr></thead>
            <tbody>
              {(events ?? []).map((e, i) => {
                const m = (e.metadata ?? {}) as Record<string, unknown>
                const ev = EVENT[e.action] ?? { label: e.action, tone: 'neutral' as const }
                const detail = e.action === 'project.deleted' ? `${m.units_removed ?? 0} units removed`
                  : e.action === 'project.category_changed' ? `${String(m.from ?? '').replace(/_/g, ' ')} → ${String(m.to ?? '').replace(/_/g, ' ')}${m.units_converted ? ` · ${m.units_converted} units converted` : ''}` : '—'
                return (
                  <tr key={i}>
                    <Td className="whitespace-nowrap">{when(e.created_at)}</Td>
                    <Td><Link className="font-medium text-brand hover:underline" href={`/platform/organisations/${e.org_id}`}>{orgName.get(e.org_id) ?? 'Workspace'}</Link></Td>
                    <Td><Badge tone={ev.tone}>{ev.label}</Badge></Td>
                    <Td>{String(m.name ?? '—')}</Td>
                    <Td className="text-muted">{detail}</Td>
                  </tr>
                )
              })}
            </tbody>
          </TableCard>
        )
      ) : list.length === 0 ? <EmptyState compact icon={MapIcon} title="No projects yet" /> : (
        <TableCard minWidth={860}>
          <thead><tr><Th>Workspace</Th><Th>Projects</Th>{STAGES.map((s) => <Th key={s}>{STAGE_LABEL[s]}</Th>)}<Th>Units</Th><Th>Plot map add-on</Th></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.orgId}>
                <Td><Link className="font-medium text-brand hover:underline" href={`/platform/organisations/${r.orgId}`}>{orgName.get(r.orgId) ?? 'Workspace'}</Link></Td>
                <Td className="font-semibold">{r.total}</Td>
                {STAGES.map((s) => <Td key={s} className={r.stages[s] ? '' : 'text-subtle'}>{r.stages[s] ?? 0}</Td>)}
                <Td>{r.units.toLocaleString('en-IN')}</Td>
                <Td>{Object.keys(r.maps).length ? Object.entries(r.maps).map(([k, n]) => `${n} ${k}`).join(' · ') : <span className="text-subtle">—</span>}</Td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      )}
    </div>
  )
}
