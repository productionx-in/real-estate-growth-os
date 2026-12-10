// app/crm/[slug]/page.tsx — city and project-type pages: Hyderabad, Bengaluru, Chennai, plots and land (lib/marketing/solution-pages.ts).
import { notFound } from 'next/navigation'
import { ProductPage, productMetadata } from '@/components/marketing/ProductPage'
import { LOCAL_PAGES, LOCAL_SLUGS, type LocalSlug } from '@/lib/marketing/solution-pages'

export const dynamicParams = false
export const generateStaticParams = () => LOCAL_SLUGS.map((slug) => ({ slug }))
const content = (slug: string) => (LOCAL_SLUGS as readonly string[]).includes(slug) ? { path: `/crm/${slug}`, ...LOCAL_PAGES[slug as LocalSlug] } : null

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const c = content((await params).slug)
  return c ? productMetadata(c) : {}
}
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const c = content((await params).slug)
  if (!c) notFound()
  return <ProductPage c={c} />
}
