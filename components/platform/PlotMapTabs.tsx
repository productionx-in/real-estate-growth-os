// Plot Maps is one place with three views: the set-up queue, customers' map requests and the project overview.
import { FilterTabs } from '@/components/platform/ConsoleUI'

export type PlotMapTab = 'queue' | 'requests' | 'projects'

export function PlotMapTabs({ active, counts, canQueue = true }: { active: PlotMapTab; counts?: Partial<Record<PlotMapTab, number>>; canQueue?: boolean }) {
  const all = [
    { key: 'queue' as const, href: '/platform/plot-maps', label: 'Queue' },
    { key: 'requests' as const, href: '/platform/plot-maps/requests', label: 'Requests' },
    { key: 'projects' as const, href: '/platform/projects', label: 'Projects' },
  ].filter((t) => canQueue || t.key === 'projects')
  return <FilterTabs label="Plot Maps" tabs={all.map((t) => ({ href: t.href, label: t.label, count: counts?.[t.key], active: t.key === active }))} />
}
