// app/platform/provision/page.tsx — Provision a customer (Platform Owner only), inside the console shell.
// POST /api/admin/organisations/provision checks the role again.
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { getConsoleAccess } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { PlatformProvisioningModal } from '@/components/admin/PlatformProvisioningModal'
import { PageHeader } from '@/components/platform/ConsoleUI'

export const metadata: Metadata = { title: 'Provision customer' }
export const dynamic = 'force-dynamic'

export default async function ProvisionPage({ searchParams }: { searchParams: Promise<{ prospect?: string }> }) {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  if (access.role !== 'super_admin') notFound()
  // Activating a demo request: start from what the person told us.
  const prospectId = (await searchParams).prospect
  let prefill: { prospectId: string; name: string; type: 'developer' | 'channel_partner'; adminEmail: string; adminName: string } | undefined
  if (prospectId && /^[0-9a-f-]{36}$/i.test(prospectId)) {
    const sales = createServiceClient() as unknown as { from: (t: string) => any } // eslint-disable-line @typescript-eslint/no-explicit-any
    const { data: p } = await sales.from('internal_prospects').select('id, company_name, org_type, contact_email, contact_name, linked_org_id').eq('id', prospectId).maybeSingle()
    if (p && !p.linked_org_id) {
      prefill = { prospectId: p.id, name: p.company_name, type: p.org_type === 'channel_partner' ? 'channel_partner' : 'developer', adminEmail: p.contact_email ?? '', adminName: p.contact_name ?? '' }
    }
  }
  return (
    <div className="space-y-5">
      <Link href="/platform/organisations" className="inline-flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-muted hover:text-foreground"><ArrowLeft className="size-4" aria-hidden="true" /> Back to organisations</Link>
      <PageHeader title="Provision customer" description="Create a customer workspace, its first admin and its subscription." />
      <PlatformProvisioningModal prefill={prefill} />
    </div>
  )
}
