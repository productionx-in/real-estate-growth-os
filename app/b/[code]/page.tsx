// app/b/[code]/page.tsx — a channel partner's no-login registration page: register a buyer in ten seconds from the
// phone. The buyer is credited to the partner for the workspace's attribution window (default 45 days), with a
// timestamped receipt. Also reached as /cp/CODE and /b?cp=CODE. The code is the key; unknown or inactive codes show the
// same page. Shows only the developer's name and project names.
import type { Metadata } from 'next'
import { createServiceClient } from '@/lib/supabase/server'
import { cleanPartnerCode, partnerAttributionDays, partnerByCode } from '@/lib/dal/spatial'
import { BrokerRegisterForm } from '@/components/partners/BrokerRegisterForm'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Register a buyer', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default async function BrokerPage({ params }: { params: Promise<{ code: string }> }) {
  const code = cleanPartnerCode((await params).code)
  const db = createServiceClient()
  const partner = code ? await partnerByCode(db as unknown as Parameters<typeof partnerByCode>[0], code) : null
  if (!code || !partner) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center bg-background px-4 text-center">
        <h1 className="text-[18px] font-semibold">This link is no longer active</h1>
        <p className="mt-2 text-[14px] text-muted">Ask the developer for a new registration link.</p>
      </main>
    )
  }
  const sdb = db as unknown as Parameters<typeof partnerByCode>[0]
  const [{ data: org }, { data: projects }, days] = await Promise.all([
    db.from('organisations').select('name').eq('id', partner.orgId).maybeSingle(),
    db.from('projects').select('id, name').eq('org_id', partner.orgId).in('status', ['pre_launch', 'launched', 'ongoing']).order('name'),
    partnerAttributionDays(sdb, partner.orgId),
  ])
  return (
    <main className="min-h-dvh bg-background px-4 py-8">
      <div className="mx-auto max-w-md space-y-5">
        <header>
          <p className="text-[12px] font-semibold uppercase tracking-wide text-subtle">{org?.name ?? 'Developer'}</p>
          <h1 className="text-[22px] font-semibold tracking-tight">Register a buyer</h1>
          <p className="mt-1 text-[14px] text-muted">For <span className="font-semibold text-foreground">{partner.firmName}</span>. Buyers you register first are credited to you for {days} days.</p>
        </header>
        <BrokerRegisterForm code={code} firmName={partner.firmName} days={days} projects={(projects ?? []).map((p) => ({ id: p.id as string, name: p.name as string }))} />
      </div>
    </main>
  )
}
