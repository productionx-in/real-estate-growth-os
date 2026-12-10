// app/solutions/[slug]/page.tsx — persona pages: builders, plotting developers, channel partners (lib/marketing/solution-pages.ts).
import { notFound } from 'next/navigation'
import { ProductPage, productMetadata } from '@/components/marketing/ProductPage'
import { SOLUTION_PAGES, SOLUTION_SLUGS, type SolutionSlug } from '@/lib/marketing/solution-pages'

export const dynamicParams = false
export const generateStaticParams = () => SOLUTION_SLUGS.map((slug) => ({ slug }))
const content = (slug: string) => (SOLUTION_SLUGS as readonly string[]).includes(slug) ? { path: `/solutions/${slug}`, ...SOLUTION_PAGES[slug as SolutionSlug] } : null

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const c = content((await params).slug)
  return c ? productMetadata(c) : {}
}
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const c = content((await params).slug)
  if (!c) notFound()
  return <ProductPage c={c} />
}
