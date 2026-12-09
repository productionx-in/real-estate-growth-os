// app/security/page.tsx — Security. Describes controls the code and database enforce today and nothing else:
// no certification, audit or uptime claim is made. Each statement maps to a mechanism in the repository.
import type { Metadata } from 'next'
import Link from 'next/link'
import { ContactLine, LegalPage } from '@/components/legal/LegalPage'
import { LEGAL } from '@/lib/legal'

export const metadata: Metadata = {
  title: { absolute: `Security — ${LEGAL.product}` },
  description: `How ${LEGAL.product} keeps each customer’s lead and sales data separate and protected: tenant isolation, role-based access, encryption, audit logs and controlled support access.`,
  alternates: { canonical: '/security' },
}

export default function SecurityPage() {
  return (
    <LegalPage
      title="Security"
      intro={
        <p>
          {LEGAL.product} holds buyer and sales data for real-estate teams, so we build it to keep each customer’s data separate and
          to limit who can see it. This page describes the protections in place today. We do not claim formal security
          certifications.
        </p>
      }
      sections={[
        {
          id: 'isolation', title: 'Each organisation’s data is separate',
          body: <p>
            Every customer organisation’s records are tied to that organisation, and the database refuses to return one
            organisation’s rows to another, even if a request is crafted by hand. Data passes between a developer and an agency only when
            the agency explicitly registers a buyer with that developer.
          </p>,
        },
        {
          id: 'access', title: 'People see only what their role allows',
          body: <ul>
            <li>Roles (owner, admin, manager, team lead, sales executive and others) decide which leads and modules each person can open. The checks run on our servers, not just in the interface.</li>
            <li>Deactivating a team member removes their access, and you can end a person’s active sessions.</li>
            <li>Sign-in can be protected with a second step for accounts that need it, and passwords must meet a minimum strength policy.</li>
          </ul>,
        },
        {
          id: 'staff', title: 'Our staff do not browse customer data',
          body: <p>
            Production X staff use a separate console that does not show customer buyer or lead data. If a customer asks for
            help that needs a look at their records, they grant time-limited support access; it expires on its own, and each view is
            recorded in the customer’s audit log. There is no impersonation of customer accounts.
          </p>,
        },
        {
          id: 'data', title: 'Protecting the data',
          body: <ul>
            <li>Traffic between your browser and RE is encrypted (HTTPS). Data is stored with Supabase and the application runs on Vercel; see our <Link className="text-[var(--brand)] hover:underline" href="/privacy">Privacy Policy</Link> for the full list of service providers.</li>
            <li>Access tokens and secrets for connected services (Meta, WhatsApp, Google and portals) are stored encrypted and are never shown back in the interface.</li>
            <li>Card and UPI details are entered with our payment provider and are not stored by RE.</li>
            <li>Inbound webhooks from connected services are verified before they are accepted.</li>
          </ul>,
        },
        {
          id: 'audit', title: 'Audit trail',
          body: <p>
            Important changes in a workspace — role changes, exports, integration changes, support access — are recorded with who did
            them and when, and owners can review them.
          </p>,
        },
        {
          id: 'backups', title: 'Resilience and your data',
          body: <p>
            Deleted leads are kept in an archive for 30 days so mistakes can be undone. Owners and admins can export their data. To
            have data erased, see <Link className="text-[var(--brand)] hover:underline" href="/data-deletion">Data deletion</Link>.
          </p>,
        },
        {
          id: 'report', title: 'Reporting a vulnerability',
          body: <p>
            If you believe you have found a security problem, please email <ContactLine email={LEGAL.privacyEmail} what="security contact email" /> with
            the details and how to reproduce it. Please give us reasonable time to fix it before sharing it more widely, and do not
            access data that is not yours. We will acknowledge your report and keep you informed.
          </p>,
        },
      ]}
    />
  )
}
