// app/dev/attendance/page.tsx — site attendance showcase for browser tests and design review: the real components with a
// chosen role (?role=sales_exec|manager|admin). The browser test answers the /api/attendance calls itself.
// Local dev and Vercel previews only; production 404s.
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AttendanceHub } from '@/components/attendance/AttendanceHub'
import { DEFAULT_PAYROLL } from '@/lib/attendance/payroll'
import { canCheckIn, canOverrideAttendance, canReviewAttendance } from '@/lib/attendance'
import type { MemberRole } from '@/types/database'

export const metadata: Metadata = { title: 'Site attendance showcase', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

const ROLES: MemberRole[] = ['sales_exec', 'manager', 'admin', 'owner', 'readonly']

export default async function AttendanceShowcase({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  const isProduction = process.env.VERCEL_ENV === 'production' || (process.env.NODE_ENV === 'production' && !process.env.VERCEL_ENV)
  if (isProduction) notFound()
  const sp = await searchParams
  const role = (ROLES.find((r) => r === sp.role) ?? 'sales_exec') as MemberRole
  return (
    <main className="mx-auto w-full max-w-3xl p-4 sm:p-6">
      <h1 className="mb-4 text-lg font-semibold text-foreground">Site attendance · {role}</h1>
      <AttendanceHub
        orgId="00000000-0000-4000-8000-000000000001" role={role} profileId="00000000-0000-4000-8000-0000000000aa"
        projects={[{ id: '00000000-0000-4000-8000-0000000000b1', name: 'Vista North' }, { id: '00000000-0000-4000-8000-0000000000b2', name: 'Lakeside Towers' }]}
        canCheckIn={canCheckIn(role)} canReview={canReviewAttendance(role)} canOverride={canOverrideAttendance(role)} payroll={DEFAULT_PAYROLL}
      />
    </main>
  )
}
