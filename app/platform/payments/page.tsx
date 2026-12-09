// app/platform/payments/page.tsx — plan requests awaiting approval, gateway health, primary provider, refunds, unapplied money, disputes,
// reconciliation exceptions and verified outages. Finance admins and the Platform Owner act; auditors read.
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getConsoleAccess } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { PAYMENT_STAFF, paymentsOverview } from '@/lib/payments/admin'
import { envResolver, type Db } from '@/lib/payments/registry'
import { PaymentsConsole } from '@/components/platform/PaymentsConsole'
import { PlanRequestQueue } from '@/components/platform/PlanRequestQueue'
import { listPlanRequests } from '@/lib/dal/plan-requests'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui'

export const metadata: Metadata = { title: 'Payments' }
export const dynamic = 'force-dynamic'

export default async function PlatformPaymentsPage() {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  if (!(PAYMENT_STAFF as readonly string[]).includes(access.role)) notFound()
  const [overview, requests] = await Promise.all([
    paymentsOverview(createServiceClient() as unknown as Db, envResolver().environment),
    listPlanRequests(),
  ])
  return (
    <div className="space-y-6">
      <Card id="plan-requests">
        <CardHeader className="flex-col items-stretch gap-0">
          <CardTitle>Plan requests ({requests.length})</CardTitle>
          <CardDescription>Workspaces that chose a plan. Their plan and limits change only when you approve (paid or on credit).</CardDescription>
        </CardHeader>
        <CardContent><PlanRequestQueue rows={requests} canAct={access.role === 'super_admin' || access.role === 'finance_admin'} /></CardContent>
      </Card>
      <PaymentsConsole overview={overview} role={access.role} userId={access.userId} />
    </div>
  )
}
