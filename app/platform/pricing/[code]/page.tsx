// app/platform/pricing/[code]/page.tsx — one plan in the pricing studio (components/platform/pricing/PlanEditor.tsx):
// prices, limits and its website card with a live preview, then every earlier version and how many customers are on it.
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getConsoleAccess } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { can, type Actor, type Db, type StaffRole } from '@/lib/platform/portal'
import { getPlanWithHistory, pricingSettings } from '@/lib/dal/pricing-catalogue'
import { MODEL_LABEL, describePrice, rupees } from '@/lib/pricing/model'
import { PageHeader, TableCard, Td, Th } from '@/components/platform/ConsoleUI'
import { PlanStudio } from '@/components/platform/pricing/PlanEditor'

export const metadata: Metadata = { title: 'Edit plan · Pricing' }
export const dynamic = 'force-dynamic'
const day = (iso: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso))

export default async function PlanPage({ params }: { params: Promise<{ code: string }> }) {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  const role = access.role as StaffRole
  if (!can(role, 'pricingView')) notFound()
  const { code } = await params
  const actor: Actor = { userId: access.userId, role }
  const db = createServiceClient() as unknown as Db
  const [r, settings] = await Promise.all([getPlanWithHistory(db, actor, code), pricingSettings(db)])
  if (!r) notFound()
  const canEdit = can(role, 'pricing')
  return (
    <div className="space-y-6">
      <Link href="/platform/pricing" className="text-[13px] font-medium text-brand hover:underline">← Pricing</Link>
      <PageHeader title={r.plan.name} description={<>For {r.plan.orgType === 'developer' ? 'developers' : 'channel-partner agencies'} · {r.plan.current ? describePrice(r.plan.current) : 'no price yet'} · v{r.plan.current?.version ?? '—'} <span className="ml-1 font-mono text-[11px] text-subtle">{r.plan.code}</span></>} />
      <PlanStudio plan={r.plan} pricesPublished={settings.pricesPublished} canEdit={canEdit} />
      <section className="space-y-2" aria-labelledby="hist-h">
        <h2 id="hist-h" className="text-[15px] font-semibold">Version history</h2>
        <TableCard minWidth={820}>
          <thead><tr><Th>Version</Th><Th>Model</Th><Th>Price</Th><Th>Annual</Th><Th>Customers on it</Th><Th>Saved</Th><Th>Note</Th></tr></thead>
          <tbody>
            {r.versions.map((v) => (
              <tr key={v.id}>
                <Td>v{v.version}{v.isCurrent && <span className="ml-1 text-[12px] font-semibold text-success">current</span>}</Td>
                <Td>{MODEL_LABEL[v.pricing_model].label}</Td>
                <Td className="text-[13px]">{describePrice(v)}</Td>
                <Td className="tabular-nums">{v.annual_cents > 0 ? rupees(v.annual_cents) : '—'}</Td>
                <Td>{v.subscribers}</Td>
                <Td className="text-[12px] text-muted">{day(v.createdAt)}</Td>
                <Td className="text-[12px] text-muted">{v.changeNote ?? ''}</Td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      </section>
    </div>
  )
}
