// app/pricing/page.tsx — Public pricing: plans from Console → Pricing; header, what is included, ROI heading, FAQ and
// closing link from Console → Website content (built-in copy as the fallback).
import type { Metadata } from 'next'
import { siteContent } from '@/lib/site-content/load'
import { SiteLink } from '@/components/marketing/SiteLink'
import { MarketingShell } from '@/components/marketing/MarketingShell'
import { PricingPlans } from '@/components/marketing/PricingPlans'
import { pricingView } from '@/lib/marketing/pricing-view'
import { RoiCalculator } from '@/components/marketing/RoiCalculator'

export async function generateMetadata(): Promise<Metadata> {
  const { seo } = await siteContent('pricing')
  return { title: { absolute: seo.title }, description: seo.description, alternates: { canonical: '/pricing' } }
}

// Plans and prices come from Console → Pricing, the words from Console → Website content; refreshed when either is
// saved or published, and at least every 5 minutes.
export const revalidate = 300

export default async function PricingPage() {
  const [view, { sections: c }] = await Promise.all([pricingView(), siteContent('pricing')])
  const { header, included, roi, faq, finalCta } = c
  return (
    <MarketingShell>
      <section className="mx-auto max-w-6xl px-4 sm:px-6 pt-14 pb-16">
        <div className="text-center max-w-2xl mx-auto">
          {header.eyebrow && <p className="text-[13px] font-semibold uppercase tracking-wider text-[var(--brand)]">{header.eyebrow}</p>}
          <h1 className="mt-2 text-[36px] sm:text-[44px] font-extrabold tracking-tight leading-tight">{header.headline}</h1>
          {header.subheadline && <p className="mt-4 text-[17px] text-[var(--foreground-muted)]">{header.subheadline}</p>}
        </div>
        <div className="mt-12"><PricingPlans view={view} /></div>
      </section>

      {included.visible && (
        <section aria-labelledby="included-heading" className="bg-[var(--background)] border-y border-[var(--border)]">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 py-16">
            <h2 id="included-heading" className="text-[26px] font-bold tracking-tight">{included.headline}</h2>
            <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {included.items.map((x) => (
                <div key={x.title}>
                  <h3 className="text-[15px] font-semibold">{x.title}</h3>
                  <p className="mt-1.5 text-[14px] text-[var(--foreground-muted)] leading-relaxed">{x.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {roi.visible && (
        <section aria-labelledby="roi-heading" className="mx-auto max-w-6xl px-4 sm:px-6 py-20">
          <div className="max-w-2xl">
            <h2 id="roi-heading" className="text-[30px] font-bold tracking-tight">{roi.headline}</h2>
            {roi.subheadline && <p className="mt-3 text-[16px] text-[var(--foreground-muted)]">{roi.subheadline}</p>}
          </div>
          <div className="mt-8"><RoiCalculator /></div>
        </section>
      )}

      <section aria-labelledby="pricing-faq" className="mx-auto max-w-3xl px-4 sm:px-6 pb-20">
        {faq.visible && (
          <>
            <h2 id="pricing-faq" className="text-[26px] font-bold tracking-tight text-center">{faq.headline}</h2>
            <div className="mt-8 divide-y divide-[var(--border)] border-y border-[var(--border)]">
              {faq.items.map((f) => (
                <details key={f.title} className="group py-4">
                  <summary className="flex items-center justify-between cursor-pointer list-none text-[16px] font-semibold">
                    {f.title}
                    <span className="ml-4 text-[var(--foreground-subtle)] group-open:rotate-45 transition-transform text-[20px] leading-none" aria-hidden="true">+</span>
                  </summary>
                  <p className="mt-2 text-[15px] text-[var(--foreground-muted)] leading-relaxed">{f.body}</p>
                </details>
              ))}
            </div>
          </>
        )}
        {finalCta.visible && finalCta.cta && (
          <p className="mt-8 text-center text-[15px]">
            {finalCta.body} <SiteLink href={finalCta.cta.href} className="font-semibold text-[var(--brand)] hover:underline">{finalCta.cta.label}</SiteLink>
          </p>
        )}
      </section>
    </MarketingShell>
  )
}
