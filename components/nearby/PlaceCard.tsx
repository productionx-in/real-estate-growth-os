'use client'
// components/nearby/PlaceCard.tsx — one nearby place: icon, name, "12 min · 4.3 km" and a one-tap Directions button
// (Google Maps; nothing about the visitor is sent until they tap). Used by the public drawer and the team panel.
import { Navigation } from 'lucide-react'
import { CATEGORY_LABELS, directionsUrl, formatTrip, type DriveSource, type LandmarkCategory } from '@/lib/nearby'
import { CategoryIcon } from './CategoryIcon'

export function PlaceCard({ place, aside }: {
  place: { name: string; category: LandmarkCategory; lat: number; lng: number; distanceKm: number | null; driveMinutes: number | null; driveSource: DriveSource }
  aside?: React.ReactNode
}) {
  const trip = formatTrip({ driveMinutes: place.driveMinutes, distanceKm: place.distanceKm, source: place.driveSource })
  return (
    <li data-testid="nearby-card" className="surface-raised flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-default bg-surface px-3 py-2.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-light text-brand"><CategoryIcon category={place.category} /></span>
      <div className="min-w-[9rem] flex-1">
        <p className="truncate text-[14px] font-medium text-foreground">{place.name}</p>
        <p className="truncate text-[12px] text-muted">{CATEGORY_LABELS[place.category]}{trip ? <> · <span className="tabular-nums">{trip}</span></> : null}</p>
      </div>
      {aside && <div className="order-last flex w-full justify-end sm:order-none sm:w-auto">{aside}</div>}
      <a href={directionsUrl(place)} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${place.name}`}
        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-default bg-surface px-3.5 text-[13px] font-semibold text-brand hover:bg-surface-hover">
        Directions <Navigation aria-hidden className="size-3.5" />
      </a>
    </li>
  )
}
