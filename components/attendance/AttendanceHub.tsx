'use client'
// Site attendance: tabs for my attendance, approvals (reviewers) and payroll (owners and admins).
// Approvals and Payroll load on demand (next/dynamic) so the check-in screen stays light on a phone.
import { useState } from 'react'
import dynamic from 'next/dynamic'
import { CheckInPanel } from './CheckInPanel'
import type { MemberRole } from '@/types/database'
import type { PayrollConfig } from '@/lib/attendance/payroll'

const Loading = () => <p className="text-[13px] text-muted">Loading…</p>
const ApprovalsPanel = dynamic(() => import('./ApprovalsPanel').then((m) => m.ApprovalsPanel), { loading: Loading })
const PayrollPanel = dynamic(() => import('./PayrollPanel').then((m) => m.PayrollPanel), { loading: Loading })

export function AttendanceHub({ orgId, role, profileId, projects, canCheckIn, canReview, canOverride, payroll }: {
  orgId: string; role: MemberRole; profileId: string; projects: { id: string; name: string }[]
  canCheckIn: boolean; canReview: boolean; canOverride: boolean; payroll: PayrollConfig
}) {
  const tabs = [{ key: 'mine', label: 'My attendance' }, ...(canReview ? [{ key: 'approvals', label: 'Approvals' }] : []), ...(canOverride ? [{ key: 'payroll', label: 'Payroll' }] : [])]
  const [tab, setTab] = useState(tabs[0].key)
  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Site attendance" className="flex gap-1 overflow-x-auto border-b border-default">
        {tabs.map((t) => (
          <button key={t.key} role="tab" type="button" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
            className={`min-h-11 shrink-0 border-b-2 px-4 text-[13px] font-medium ${tab === t.key ? 'border-brand text-brand' : 'border-transparent text-muted hover:text-foreground'}`}>{t.label}</button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'mine' && <CheckInPanel orgId={orgId} projects={projects} canCheckIn={canCheckIn} />}
        {tab === 'approvals' && canReview && <ApprovalsPanel orgId={orgId} role={role} profileId={profileId} canOverride={canOverride} />}
        {tab === 'payroll' && canOverride && <PayrollPanel orgId={orgId} initial={payroll} />}
      </div>
    </div>
  )
}
