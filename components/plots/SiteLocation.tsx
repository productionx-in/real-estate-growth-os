// components/plots/SiteLocation.tsx — where the project is: a satellite view of the site and one-tap directions
// (Google Maps; no key, nothing about the visitor is sent until they tap). Shown on the public map when the project
// has its location set (Projects → Edit → Location).
import { MapPin, Navigation } from 'lucide-react'

export function SiteLocation({ lat, lng, name }: { lat: number; lng: number; name: string }) {
  const at = `${lat.toFixed(6)},${lng.toFixed(6)}`
  return (
    <section aria-label="Site location" className="surface-raised overflow-hidden rounded-2xl border border-default bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <p className="flex items-center gap-2 text-[14px] font-semibold"><MapPin className="size-4 text-brand" aria-hidden /> Site location</p>
        <a href={`https://www.google.com/maps/dir/?api=1&destination=${at}`} target="_blank" rel="noopener noreferrer"
          className="btn-primary inline-flex min-h-11 items-center gap-2 rounded-full bg-brand px-4 text-[13px] font-semibold text-brand-foreground hover:bg-brand-hover">
          <Navigation className="size-4" aria-hidden /> Directions
        </a>
      </div>
      <iframe title={`Satellite view of ${name}`} src={`https://maps.google.com/maps?q=${at}&t=k&z=17&output=embed`}
        className="block h-72 w-full border-0 sm:h-80" loading="lazy" referrerPolicy="no-referrer" />
    </section>
  )
}
