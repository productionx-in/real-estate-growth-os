// app/dev/satellite/page.tsx — satellite alignment showcase for browser tests and design review: the real PlotMap with a
// pinned layout (Masterplan | Satellite), a map without a pin (no switch), and the alignment tool. The browser test answers
// the tile and PATCH requests itself. Local dev and Vercel previews only; production 404s.
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PlotMap } from '@/components/plots/PlotMap'
import { SatelliteAlignment } from '@/components/plots/SatelliteAlignment'
import { sampleLayout } from '@/lib/plots/sample'
import { defaultSatelliteCorners } from '@/lib/plots/satellite'

export const metadata: Metadata = { title: 'Satellite alignment showcase', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

const SITE = { lat: 17.4401, lng: 78.3489 }

export default async function SatelliteShowcase({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const isProduction = process.env.VERCEL_ENV === 'production' || (process.env.NODE_ENV === 'production' && !process.env.VERCEL_ENV)
  if (isProduction) notFound()
  const { view } = await searchParams
  const map = sampleLayout()
  const corners = defaultSatelliteCorners(SITE, map.viewBox, 320)
  const contact = { phone: '+91 90000 00000', projectName: 'Sample Enclave', orgName: 'Sample Developers' }
  return (
    <main className="mx-auto w-full max-w-6xl space-y-8 p-4 sm:p-6">
      {view === 'plain' ? (
        <section aria-label="Map without satellite"><h1 className="mb-3 text-lg font-semibold">No satellite pin</h1>
          <PlotMap mode="public" {...map} showPrices contact={contact} enquiryToken="x" /></section>
      ) : view === 'editor' ? (
        <section aria-label="Alignment tool"><h1 className="mb-3 text-lg font-semibold">Alignment tool</h1>
          <SatelliteAlignment orgId="00000000-0000-4000-8000-000000000001" layoutId="00000000-0000-4000-8000-0000000000c1" viewBox={map.viewBox} shapes={map.geometry.shapes} plots={map.plots}
            saved={null} savedOpacity={0.85} site={SITE} endpoint="/api/dev-satellite"
            landmarks={[{ id: 'l1', name: 'Metro station', lat: 17.4455, lng: 78.3512 }, { id: 'l2', name: 'Outer Ring Road exit', lat: 17.4302, lng: 78.3401 }]} />
        </section>
      ) : view === 'saved' ? (
        <section aria-label="Alignment tool, already pinned"><h1 className="mb-3 text-lg font-semibold">Alignment tool (pinned)</h1>
          <SatelliteAlignment orgId="00000000-0000-4000-8000-000000000001" layoutId="00000000-0000-4000-8000-0000000000c1" viewBox={map.viewBox} shapes={map.geometry.shapes} plots={map.plots}
            saved={corners} savedOpacity={0.6} site={null} endpoint="/api/dev-satellite" />
        </section>
      ) : (
        <section aria-label="Map with satellite"><h1 className="mb-3 text-lg font-semibold">Pinned layout</h1>
          <PlotMap mode="public" {...map} showPrices contact={contact} enquiryToken="x" satellite={{ corners, opacity: 0.85 }}
            costSettings={{ gstPct: 5, stampDutyPct: 6, registrationPct: 1, charges: [] }} /></section>
      )}
    </main>
  )
}
