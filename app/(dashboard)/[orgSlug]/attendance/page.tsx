// Site attendance: field staff check in at a project (distance to the site is measured on the server), managers and
// admins approve or reject, owners and admins revert decisions and export approved hours to payroll.
import type { Metadata } from 'next'
import { PageShell } from '@/components/layout/PageShell'
import { AttendanceHub } from '@/components/attendance/AttendanceHub'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { createServiceClient } from '@/lib/supabase/server'
import { canCheckIn, canOverrideAttendance, canReviewAttendance } from '@/lib/attendance'
import { getPayrollConfig } from '@/lib/dal/attendance'
import { DEFAULT_PAYROLL } from '@/lib/attendance/payroll'

export const metadata: Metadata = { title: 'Site attendance' }
export const dynamic = 'force-dynamic'

export default async function AttendancePage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params
  const { org, role, profile } = await getVerifiedWorkspace(orgSlug)
  const overrider = canOverrideAttendance(role)
  const [{ data: projects }, payroll] = await Promise.all([
    createServiceClient().from('projects').select('id, name').eq('org_id', org.id).order('name'),
    overrider ? getPayrollConfig(org.id) : Promise.resolve(DEFAULT_PAYROLL),
  ])
  return (
    <PageShell title="Site attendance" description="Check in at the project site. Your manager approves it, and approved hours go to payroll.">
      <div className="mx-auto w-full max-w-3xl p-4 sm:p-6">
        <AttendanceHub
          orgId={org.id} role={role} profileId={profile.id}
          projects={(projects ?? []).map((p) => ({ id: p.id as string, name: p.name as string }))}
          canCheckIn={canCheckIn(role)} canReview={canReviewAttendance(role)} canOverride={overrider} payroll={payroll}
        />
      </div>
    </PageShell>
  )
}
