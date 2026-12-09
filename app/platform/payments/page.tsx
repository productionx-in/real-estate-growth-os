// app/platform/payments/page.tsx — plan requests awaiting approval, gateway health, primary provider, refunds, unapplied money, disputes,
// reconciliation exceptions and verified outages. Finance admins and the Platform Owner act; auditors read.
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getConsoleAccess } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { PAYMENT_STAFF, paymentsOverview } from '@/lib/payments/admin'
import { envResolver, type Db } from '@/lib/payments/registry'
import { PaymentsConsole, type PaymentsTab } from '@/components/platform/PaymentsConsole'
import { PlanRequestQueue } from '@/components/platform/PlanRequestQueue'
import { listPlanRequests } from '@/lib/dal/plan-requests'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui'
import { FilterTabs, PageHeader } from '@/components/platform/ConsoleUI'

export const metadata: Metadata = { title: 'Payments' }
export const dynamic = 'force-dynamic'

const TABS: PaymentsTab[] = ['requests', 'invoices', 'gateways', 'disputes']

export default async function PlatformPaymentsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  if (!(PAYMENT_STAFF as readonly string[]).includes(access.role)) notFound()
  const sp = await searchParams
  const tab = (TABS as string[]).includes(sp.tab ?? '') ? (sp.tab as PaymentsTab) : 'requests'
  const [overview, requests] = await Promise.all([
    paymentsOverview(createServiceClient() as unknown as Db, envResolver().environment),
    listPlanRequests(),
  ])
  const openRefunds = overview.refunds.filter((r) => r.status === 'requested' || r.status === 'approved').length
  const t = (key: PaymentsTab, label: string, count?: number, tone?: 'danger') => ({ href: `/platform/payments?tab=${key}`, label, count, active: tab === key, tone })
  return (
    <div className="space-y-5">
      <PageHeader title="Payments" description={`Environment: ${overview.environment}. Gateway credentials are set in the server environment, never here. There is no automatic failover.`} />
      <FilterTabs label="Payments sections" tabs={[
        t('requests', 'Plan Requests', requests.length),
        t('invoices', 'Invoices', overview.unapplied.filter((u) => u.status === 'open').length + overview.reconciliation.length),
        t('gateways', 'Gateways & GST', overview.alerts.length || undefined, overview.alerts.length ? 'danger' : undefined),
        t('disputes', 'Disputes & Refunds', overview.disputes.length + openRefunds),
      ]} />
      {tab === 'requests' ? (
        <Card id="plan-requests">
          <CardHeader className="flex-col items-stretch gap-0">
            <CardTitle>Plan requests ({requests.length})</CardTitle>
            <CardDescription>Workspaces that chose a plan. Their plan and limits change only when you approve (paid or on credit).</CardDescription>
          </CardHeader>
          <CardContent><PlanRequestQueue rows={requests} canAct={access.role === 'super_admin' || access.role === 'finance_admin'} /></CardContent>
        </Card>
      ) : null}
      {tab !== 'requests' && <PaymentsConsole overview={overview} role={access.role} userId={access.userId} tab={tab} />}
    </div>
  )
}
