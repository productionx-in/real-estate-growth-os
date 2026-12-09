// app/data-deletion/page.tsx — how to have personal data and a connected account's data deleted. Required for Meta and
// Google app review. Describes only what the product does today: leads archive for 30 days then are removed, owners
// can export, and workspace closure or an individual's erasure is handled by request to the privacy contact.
import type { Metadata } from 'next'
import Link from 'next/link'
import { ContactLine, LegalPage } from '@/components/legal/LegalPage'
import { LEGAL, legalEntity } from '@/lib/legal'

export const metadata: Metadata = {
  title: { absolute: `Data deletion — ${LEGAL.product}` },
  description: `How to ask ${legalEntity()} to delete your personal data or your workspace’s data in ${LEGAL.product}, and to remove data received through Facebook, Instagram, WhatsApp or Google connections.`,
  alternates: { canonical: '/data-deletion' },
}

export default function DataDeletionPage() {
  return (
    <LegalPage
      title="Data deletion"
      intro={
        <p>
          You can ask for your data to be deleted at any time. This page explains how, and what happens next. It applies to
          data held in {LEGAL.product} and to data we received through a Facebook, Instagram, WhatsApp or Google connection.
        </p>
      }
      sections={[
        {
          id: 'request', title: 'How to ask us to delete data',
          body: <>
            <p>
              Email <ContactLine email={LEGAL.privacyEmail} what="privacy contact email" /> with the subject “Data deletion”. Tell us
              who you are and what to delete: your own personal data, or a whole workspace. Use the email address you signed up
              with, or the phone number or email the data relates to, so we can find it. We may ask you to confirm your identity
              before we delete anything.
            </p>
            <p>
              We acknowledge requests promptly, tell you when the deletion is complete, and keep the request itself as a record
              that it was handled.
            </p>
          </>,
        },
        {
          id: 'buyers', title: 'If you are a buyer or enquirer',
          body: <p>
            If your details were entered by a developer or agency using {LEGAL.product} (for example through a lead form or an
            advertisement), that organisation decides what is kept. Ask them to delete your data, or write to us and we will pass
            your request to them and help them complete it.
          </p>,
        },
        {
          id: 'workspace', title: 'If you run a workspace',
          body: <ul>
            <li><strong>Leads:</strong> deleting a lead moves it to the Archive, where it is kept for 30 days so a mistake can be undone, then removed. Admins can restore it during that time.</li>
            <li><strong>Export first:</strong> owners and admins can download their data from Settings → Export before asking us to close the workspace.</li>
            <li><strong>Closing a workspace:</strong> write to us from the owner’s email. We confirm the export period with you, then erase the workspace’s data, including leads, projects, inventory, documents and connection credentials.</li>
            <li><strong>Team members:</strong> deactivating a member removes their access straight away. Their name may stay on past activity records so the workspace’s history stays accurate, unless you ask us to erase or anonymise it.</li>
          </ul>,
        },
        {
          id: 'connected', title: 'Data received through Facebook, Instagram, WhatsApp or Google',
          body: <>
            <p>To stop and remove data that came in through a connected account:</p>
            <ol className="list-decimal ml-5 space-y-1.5">
              <li>In {LEGAL.product}, open Settings → Integrations and disconnect the account. This revokes our access and stops new data arriving.</li>
              <li>If you prefer, remove {LEGAL.product} from the app permissions in your Facebook, Instagram or Google account settings. This has the same effect.</li>
              <li>To erase the leads, messages and tokens already stored, email us as described above. We delete the connection’s stored credentials and the data received through it from that workspace.</li>
            </ol>
          </>,
        },
        {
          id: 'what', title: 'What we delete and what we must keep',
          body: <ul>
            <li>We delete the personal data you ask us to, from the live service, and it leaves backups as they are overwritten on their rolling cycle.</li>
            <li>We keep invoices, payment records and other records that Indian tax or company law requires us to keep, with restricted access, for the period the law requires.</li>
            <li>Audit records of security events (who signed in, who changed what) may be kept in a form that no longer identifies you where we can do that without losing their purpose.</li>
          </ul>,
        },
        {
          id: 'more', title: 'More',
          body: <p>
            See our <Link className="text-[var(--brand)] hover:underline" href="/privacy">Privacy Policy</Link> for your other rights and
            for how to raise a grievance.
          </p>,
        },
      ]}
    />
  )
}
