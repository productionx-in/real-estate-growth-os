// app/dev/nearby/page.tsx — Nearby & Connectivity showcase: the buyer drawer over a stand-in plot map, and the team panel
// (its API calls are answered by the browser test). Local dev and Vercel previews only; production 404s.
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { NearbyDrawer } from '@/components/nearby/NearbyDrawer'
import { NearbyPanel } from '@/components/nearby/NearbyPanel'

export const metadata: Metadata = { title: 'Nearby & Connectivity', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

const PLACES = [
  { id: '1', name: 'City Care Hospital', category: 'hospital', lat: 17.4399, lng: 78.4983, distanceKm: 4.3, driveMinutes: 12, driveSource: 'google' },
  { id: '2', name: 'Orchids International School', category: 'school', lat: 17.41, lng: 78.5, distanceKm: 2.1, driveMinutes: 7, driveSource: 'manual' },
  { id: '3', name: 'Lake View Park', category: 'park', lat: 17.39, lng: 78.49, distanceKm: 0.85, driveMinutes: 3, driveSource: 'estimate' },
  { id: '4', name: 'Metro Station', category: 'transit', lat: 17.4, lng: 78.48, distanceKm: 5.2, driveMinutes: 15, driveSource: 'google' },
  { id: '5', name: 'Forum Mall', category: 'shopping', lat: 17.45, lng: 78.38, distanceKm: 9.6, driveMinutes: 28, driveSource: 'google' },
  { id: '6', name: 'Airport', category: 'landmark', lat: 17.24, lng: 78.43, distanceKm: 31, driveMinutes: 52, driveSource: 'google' },
] as const

export default async function NearbyShowcase({ searchParams }: { searchParams: Promise<{ embed?: string }> }) {
  const isProduction = process.env.VERCEL_ENV === 'production' || (process.env.NODE_ENV === 'production' && !process.env.VERCEL_ENV)
  if (isProduction) notFound()
  const { embed } = await searchParams
  return (
    <main className="min-h-dvh bg-background px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <h1 className="text-[22px] font-semibold">Nearby & Connectivity</h1>
        <section aria-label="Stand-in plot map" data-testid="plots" className="surface-raised grid h-96 grid-cols-6 gap-1 rounded-2xl border border-default bg-surface p-3">
          {Array.from({ length: 36 }, (_, i) => <button key={i} type="button" className="rounded bg-success-bg text-[11px] text-success" data-plot={i}>{i + 1}</button>)}
        </section>
        {!embed && <NearbyDrawer places={[...PLACES]} project={{ lat: 17.385, lng: 78.4867 }} projectName="Green Enclave" />}
        <section className="surface-raised rounded-2xl border border-default bg-surface p-4"><NearbyPanel projectId="00000000-0000-0000-0000-0000000000a1" orgSlug="demo" /></section>
      </div>
    </main>
  )
}
