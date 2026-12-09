// app/disclaimer/page.tsx — Disclaimer. What RE is and is not: a software tool, not a broker or legal/financial adviser;
// third-party platform data and plot/layout maps are informational. No guarantee of outcomes is made.
import type { Metadata } from 'next'
import Link from 'next/link'
import { ContactLine, LegalPage } from '@/components/legal/LegalPage'
import { LEGAL, legalEntity } from '@/lib/legal'

export const metadata: Metadata = {
  title: { absolute: `Disclaimer — ${LEGAL.product}` },
  description: `What ${LEGAL.product} does and does not do: it is software for managing leads and sales, not a broker, and information shown in it depends on what customers and connected services provide.`,
  alternates: { canonical: '/disclaimer' },
}

export default function DisclaimerPage() {
  return (
    <LegalPage
      title="Disclaimer"
      intro={<p>This page explains the limits of what {LEGAL.product}, from {legalEntity()}, does. It sits alongside our <Link className="text-[var(--brand)] hover:underline" href="/terms">Terms of Service</Link>.</p>}
      sections={[
        {
          id: 'software', title: 'We provide software, not brokerage',
          body: <p>
            {LEGAL.product} is software that helps real-estate developers and channel partner agencies manage enquiries, sales teams,
            inventory, site visits and bookings. {legalEntity()} is not a real-estate broker, agent, developer or financial
            institution, is not a party to any sale between our customers and their buyers, and does not guarantee any sale.
          </p>,
        },
        {
          id: 'information', title: 'Information is provided by customers',
          body: <p>
            Project details, prices, availability, floor plans, plot maps and similar information shown to buyers is entered by our customers
            and is theirs to keep accurate. Maps and layouts are illustrations for orientation, not surveyed or legal plans. Buyers should
            confirm details, approvals and registrations directly with the developer or agency and, where needed, a qualified professional.
          </p>,
        },
        {
          id: 'advice', title: 'No professional advice',
          body: <p>
            Nothing in {LEGAL.product}, on this website, or from our assistant (Rio) is legal, tax, financial or investment advice. Rio
            answers from product documentation and the customer’s own data and can be wrong; check anything important.
          </p>,
        },
        {
          id: 'third-party', title: 'Third-party services',
          body: <p>
            {LEGAL.product} can connect to services such as Meta (Facebook, Instagram and WhatsApp), Google Ads and property portals.
            We are not affiliated with or endorsed by those companies; their names belong to them. Their availability, rules and fees
            are outside our control, and a change on their side may affect what reaches {LEGAL.product}.
          </p>,
        },
        {
          id: 'results', title: 'No guaranteed results',
          body: <p>
            Reports, scores, forecasts and suggestions in {LEGAL.product} reflect the data entered and are meant to support decisions, not
            to promise results. We work to keep the service available and accurate but provide it “as is”, to the extent the law allows,
            and are not liable for indirect or consequential loss. Our Terms set out the rest.
          </p>,
        },
        {
          id: 'contact', title: 'Questions',
          body: <p>Write to <ContactLine email={LEGAL.supportEmail} what="contact email" />.</p>,
        },
      ]}
    />
  )
}
