'use client'
// components/nearby/NearbyDrawer.tsx — the buyer-facing "Nearby & Connectivity" drawer on the shared plot map. A small floating
// button opens a sheet (a bottom sheet on phones, a side panel on desktop) that only appears when asked, so it never sits on
// top of the plots. Category chips, cards with "12 min · 4.3 km" and a one-tap Directions button, plus "Directions to Project".
// The places come from the cache in the page's server data: no Maps request is made here.
import { useMemo, useState } from 'react'
import { Navigation, Compass } from 'lucide-react'
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet'
import { cn } from '@/lib/utils/cn'
import { directionsUrl, filterLandmarks, visibleChips, type FilterChipId } from '@/lib/nearby'
import type { PublicLandmark } from '@/lib/dal/landmarks'
import { PlaceCard } from './PlaceCard'

export function NearbyDrawer({ places, project, projectName }: { places: PublicLandmark[]; project: { lat: number; lng: number } | null; projectName: string }) {
  const [chip, setChip] = useState<FilterChipId>('all')
  const ordered = places
  const chips = useMemo(() => visibleChips(ordered), [ordered])
  const shown = filterLandmarks(ordered, chip)
  if (!ordered.length) return null
  return (
    <Sheet>
      <SheetTrigger asChild>
        <button type="button" data-testid="nearby-open"
          className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-40 inline-flex min-h-11 items-center gap-2 rounded-full bg-brand px-4 text-[13px] font-semibold text-brand-foreground [box-shadow:var(--shadow-lg)] hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Compass aria-hidden className="size-4" /> Nearby & Connectivity
        </button>
      </SheetTrigger>
      <SheetContent title="Nearby & Connectivity" description={`Hospitals, schools, parks, transit and more around ${projectName}.`}>
        <div className="space-y-4" data-testid="nearby-sheet">
          {project && (
            <a href={directionsUrl(project)} target="_blank" rel="noopener noreferrer"
              className="btn-primary inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-brand px-4 text-[14px] font-semibold text-brand-foreground hover:bg-brand-hover">
              <Navigation aria-hidden className="size-4" /> Directions to Project
            </a>
          )}
          <div role="group" aria-label="Filter places" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {chips.map((c) => (
              <button key={c.id} type="button" aria-pressed={chip === c.id} onClick={() => setChip(c.id)}
                className={cn('inline-flex min-h-9 shrink-0 items-center rounded-full border px-3.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  chip === c.id ? 'border-brand bg-brand-light text-brand' : 'border-default bg-surface text-foreground hover:bg-surface-hover')}>
                {c.label}
              </button>
            ))}
          </div>
          <ul className="space-y-2" aria-live="polite">
            {shown.map((p) => <PlaceCard key={p.id} place={p} />)}
          </ul>
          <p className="text-[11px] text-subtle">Distances and drive times are approximate and can vary with traffic.</p>
        </div>
      </SheetContent>
    </Sheet>
  )
}
