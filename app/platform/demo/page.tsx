// app/platform/demo/page.tsx — the showcase demo login (Platform Owner / Platform admin): switch it on or off, set the
// demo e-mail and password, and reset the sample data. The demo is a separate is_demo workspace (lib/demo/showcase.ts).
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getConsoleAccess } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { can, type StaffRole } from '@/lib/platform/portal'
import { demoStatus } from '@/lib/demo/showcase'
import { DemoAccessForm } from '@/components/platform/DemoAccessForm'
import { PageHeader } from '@/components/platform/ConsoleUI'

export const metadata: Metadata = { title: 'Demo access' }
export const dynamic = 'force-dynamic'

export default async function DemoAccessPage() {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  if (!can(access.role as StaffRole, 'demo')) notFound()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const status = await demoStatus(createServiceClient() as any)
  return (
    <div className="space-y-5">
      <PageHeader title="Demo access" description="A demo login for prospects: the real app with fictional sample data in its own workspace. It never sees customer data or admin controls, and sends no e-mail." />
      <DemoAccessForm initial={status} />
    </div>
  )
}
