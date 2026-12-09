// app/about/page.tsx — About. A short, factual company and product page; no claims about customers, funding or scale.
import type { Metadata } from 'next'
import Link from 'next/link'
import { ContactLine, LegalPage } from '@/components/legal/LegalPage'
import { LEGAL, legalEntity } from '@/lib/legal'

export const metadata: Metadata = {
  title: { absolute: `About — ${LEGAL.product} by ${LEGAL.brand}` },
  description: `${LEGAL.product} by ${LEGAL.brand} is lead-management and sales software for real-estate developers and channel partner agencies, built in ${LEGAL.location.split(',')[0]}, India.`,
  alternates: { canonical: '/about' },
}

export default function AboutPage() {
  return (
    <LegalPage
      title={`About ${LEGAL.product}`}
      intro={<p>{LEGAL.product} is lead-management and sales software for real-estate developers and channel partner agencies, made by {legalEntity()} in {LEGAL.location}.</p>}
      sections={[
        {
          id: 'what', title: 'What it does',
          body: <p>
            {LEGAL.product} brings enquiries from ads, portals and your website into one place, assigns them to the right salesperson,
            tracks follow-ups, site visits and bookings, and shows managers what is working. It also manages projects and inventory and
            lets channel partners register and track their buyers. See the <Link className="text-[var(--brand)] hover:underline" href="/features">features</Link> and <Link className="text-[var(--brand)] hover:underline" href="/pricing">pricing</Link>.
          </p>,
        },
        {
          id: 'who', title: 'Who makes it',
          body: <p>
            {LEGAL.product} is a product of {LEGAL.brand}. We are based in {LEGAL.location}, and build the software for how Indian real-estate sales
            teams actually work: lead sources, WhatsApp follow-up, site visits and partner channels.
          </p>,
        },
        {
          id: 'trust', title: 'How we treat your data',
          body: <p>
            Each customer’s data is kept separate and is never sold or used for our own marketing. Read the <Link className="text-[var(--brand)] hover:underline" href="/privacy">Privacy Policy</Link> and{' '}
            <Link className="text-[var(--brand)] hover:underline" href="/security">Security</Link> pages for the detail.
          </p>,
        },
        {
          id: 'contact', title: 'Get in touch',
          body: <p>
            Email <ContactLine email={LEGAL.salesEmail} what="contact email" /> or call {LEGAL.phone}, or use the <Link className="text-[var(--brand)] hover:underline" href="/contact">contact page</Link> to book a demo.
          </p>,
        },
      ]}
    />
  )
}
