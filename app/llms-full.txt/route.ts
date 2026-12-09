// app/llms-full.txt/route.ts — the long form of /llms.txt for AI assistants and answer engines: what RE is, who it is for,
// every capability with its honest status (from the capability register), the public pages, and the company contact.
// Generated from the same sources as the website, so it never claims more than the site does.
import { COMPANY_NAME, PRODUCT_DESCRIPTOR, PRODUCT_NAME } from '@/lib/brand'
import { CAPABILITIES, type CapabilityStatus } from '@/lib/marketing/capabilities'
import { SITE_PAGES } from '@/lib/marketing/site-pages'
import { PRICES_PUBLISHED } from '@/lib/marketing/pricing'
import { LEGAL } from '@/lib/legal'
import { absolute, siteUrl } from '@/lib/site/urls'

const STATUS_TEXT: Record<CapabilityStatus, string | null> = {
  in_production: 'available', available: 'available', needs_setup: 'available; needs the customer’s own account connected',
  partial: 'partially available', planned: 'planned', not_available: null,
}

export function GET() {
  const site = siteUrl()
  const url = (p: string) => absolute(p, site)
  const caps = Object.values(CAPABILITIES)
  const lines = [
    `# ${PRODUCT_NAME} (full description)`,
    '',
    `${PRODUCT_NAME} is a ${PRODUCT_DESCRIPTOR} for real estate developers, builders and channel partner agencies in India, made by ${COMPANY_NAME}. Canonical site: ${url('/')}`,
    '',
    '## Who it is for',
    '- Real estate developers and builders: lead capture and routing, sales teams, projects and unit inventory, interactive plot maps, site visits, holds and bookings.',
    '- Channel partners, brokers and agencies: their own workspace for buyers and leads, partner links with buyer-open receipts, buyer registration with developers.',
    '',
    '## Capabilities and their status',
    ...caps.filter((c) => STATUS_TEXT[c.status]).map((c) => `- ${c.name} (${STATUS_TEXT[c.status]}): ${c.summary}${'publicNote' in c && c.publicNote ? ` ${c.publicNote}` : ''}`),
    '',
    '## Not available',
    ...caps.filter((c) => c.status === 'not_available').map((c) => `- ${c.name}`),
    '',
    '## Pages',
    ...SITE_PAGES.map((p) => `- [${p.label}](${url(p.path)}): ${p.blurb}`),
    '',
    '## Pricing',
    PRICES_PUBLISHED ? `- Published at ${url('/pricing')}.` : '- Prices are provided on request.',
    '',
    '## Company',
    `- ${COMPANY_NAME}, ${LEGAL.location}`,
    ...(LEGAL.supportEmail ? [`- Email: ${LEGAL.supportEmail}`] : []),
    ...(LEGAL.phone ? [`- Phone: ${LEGAL.phone}`] : []),
    `- Short version: ${url('/llms.txt')}`,
    '',
  ]
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } })
}
