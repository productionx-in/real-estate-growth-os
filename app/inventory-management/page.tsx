// app/inventory-management/page.tsx — Real estate inventory management: a major product category, not a CRM add-on.
// The words (hero, definition, outcomes, how it works, detail sections, FAQ, SEO) come from Console → Website content
// with the approved built-in copy as the fallback; capability cards and related links stay here.
import type { Metadata } from 'next'
import { ProductPage, productMetadata, type ProductPageContent } from '@/components/marketing/ProductPage'
import { siteContent } from '@/lib/site-content/load'
import { paragraphs } from '@/lib/site-content/schema'

export const revalidate = 300

const fixed = {
  path: '/inventory-management',
  breadcrumb: 'Inventory management',
  capabilityGroups: [
    { heading: 'Projects and structure', ids: ['projects', 'hierarchy', 'units', 'inventory_import'] },
    { heading: 'Availability and control', ids: ['inventory_status', 'unit_blocking', 'bookings', 'inventory_history', 'inventory_views'] },
    { heading: 'Sharing and reporting', ids: ['price_permissions', 'project_sharing', 'lead_requirements', 'inventory_absorption', 'microsites'] },
  ],
  related: [
    { href: '/site-visits-and-bookings', label: 'Site visits & bookings', body: 'From a scheduled visit to a held and booked unit.' },
    { href: '/channel-partner-management', label: 'Channel partner management', body: 'Share projects and inventory with partner agencies.' },
    { href: '/resources/real-estate-inventory-management-guide', label: 'Guide: managing real estate inventory', body: 'How developers structure, price and control unit inventory.' },
  ],
} satisfies Partial<ProductPageContent>

async function content(): Promise<ProductPageContent> {
  const { seo, sections: s } = await siteContent('inventory')
  const shown = <T,>(visible: boolean, v: T) => (visible ? v : undefined)
  return {
    ...fixed,
    metaTitle: seo.title, metaDescription: seo.description,
    eyebrow: s.hero.eyebrow, h1: s.hero.headline, intro: s.hero.body, primaryCta: s.hero.cta ?? undefined,
    definition: shown(s.definition.visible, { question: s.definition.headline, answer: s.definition.body }),
    outcomes: shown(s.outcomes.visible, s.outcomes.items.map((i) => ({ title: i.title, body: i.body }))),
    workflow: shown(s.workflow.visible, { heading: s.workflow.headline, intro: s.workflow.subheadline || undefined, steps: s.workflow.items.map((i) => ({ title: i.title, body: i.body })) }),
    sections: shown(s.details.visible, s.details.items.map((i) => ({ heading: i.title, paragraphs: paragraphs(i.body) }))),
    faq: shown(s.faq.visible, s.faq.items.map((i) => ({ q: i.title, a: i.body }))),
  }
}

export async function generateMetadata(): Promise<Metadata> { return productMetadata(await content()) }
export default async function Page() { return <ProductPage c={await content()} /> }
