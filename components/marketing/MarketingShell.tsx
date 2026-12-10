// components/marketing/MarketingShell.tsx — every public page: header, announcement bar, footer and Rio. The site-wide
// words (header button, announcement, footer text and links, expert WhatsApp, walkthrough link) come from Console →
// Website content → "Header, footer & announcement", with the built-in copy as the fallback.
import { MarketingHeader } from './MarketingHeader'
import { MarketingFooter } from './MarketingFooter'
import { SiteBeacon } from './SiteBeacon'
import { SiteLink } from './SiteLink'
import { DemoModalHost } from './DemoModal'
import { SupportBubble } from '@/components/support/SupportBubble'
import { JsonLd, organizationJsonLd, softwareApplicationJsonLd, websiteJsonLd } from './JsonLd'
import { siteContent } from '@/lib/site-content/load'

export async function MarketingShell({ children }: { children: React.ReactNode }) {
  const g = await siteContent('global')
  const contacts = {
    ...(g.expertWhatsapp ? { expert: g.expertWhatsapp } : {}),
    ...(g.walkthroughUrl ? { walkthrough: g.walkthroughUrl } : {}),
  }
  return (
    <div className="min-h-screen flex flex-col bg-background text-[var(--foreground)] text-[15px]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:bg-white focus:rounded">Skip to content</a>
      {/* The same entity description on every public page: who we are, what the site is, what the product is. */}
      <JsonLd data={[organizationJsonLd(), websiteJsonLd(), softwareApplicationJsonLd()]} />
      {g.announcement.visible && g.announcement.text && (
        <div role="region" aria-label="Announcement" className="bg-[var(--ink)] px-4 py-2 text-center text-[13px] text-[#e2e8f0]">
          {g.announcement.text}
          {g.announcement.cta && <> <SiteLink href={g.announcement.cta.href} className="ml-1 font-semibold text-[#fff] underline underline-offset-2">{g.announcement.cta.label}</SiteLink></>}
        </div>
      )}
      <MarketingHeader cta={g.headerCta} />
      <main id="main" className="flex-1 pb-20 md:pb-24">{children}</main>
      <MarketingFooter blurb={g.footer.blurb} extraLinks={g.footer.links} />
      <SupportBubble context="website" contacts={contacts} />
      <SiteBeacon />
      <DemoModalHost />
    </div>
  )
}
