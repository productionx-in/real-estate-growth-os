// app/dev/rio/page.tsx — Rio character showcase: every expression, both placements, light and dark, with controls to
// pause the loops and to simulate the situations Rio reacts to. Local dev and Vercel previews only; production 404s.
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Showcase } from './Showcase'

export const metadata: Metadata = { title: 'Rio character', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

export default function RioShowcasePage() {
  const isProduction = process.env.VERCEL_ENV === 'production' || (process.env.NODE_ENV === 'production' && !process.env.VERCEL_ENV)
  if (isProduction) notFound()
  return <Showcase />
}
