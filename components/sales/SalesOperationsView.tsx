// components/sales/SalesOperationsView.tsx
'use client'

import { EmptyState } from '@/components/ui/empty-state'
import { BookmarkCheck } from 'lucide-react'
import Link from 'next/link'
import React, { useState } from 'react'
import type { Booking, Deal, ActiveHold } from '@/lib/sales/types'
import { isLiveBooking } from '@/lib/sales/booking-status'
import { StatusPill } from '@/components/ui/badge'

interface SalesOperationsViewProps {
  initialBookings: Booking[]
  initialDeals: Deal[]
  /** Units on hold now (unit_holds). */
  initialHolds?: ActiveHold[]
  initialTab?: 'bookings' | 'deals'
  orgName: string
  orgSlug?: string
  orgId?: string
  /** Active leads per pipeline stage, from Leads (whole organisation). */
  leadCounts?: Record<string, number>
}

export function SalesOperationsView({
  initialBookings,
  initialDeals,
  initialHolds = [],
  initialTab,
  orgName: _orgName,
  orgSlug,
  orgId,
  leadCounts,
}: SalesOperationsViewProps) {
  const [activeTab, setActiveTab] = useState<'bookings' | 'deals'>(initialTab ?? 'deals')
  const [bookings] = useState<Booking[]>(initialBookings)
  // Live bookings: the same count Home, Projects and Analytics show (lib/sales/booking-status.ts).
  const liveBookings = bookings.filter((b) => isLiveBooking(b.status))
  const [deals] = useState<Deal[]>(initialDeals)

  return (
    <div className="space-y-6">
      {/* Tabs */}
      <div className="-mx-4 border-b border-default px-4 sm:mx-0 sm:px-0">
        <nav className="-mb-px flex gap-6 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Tabs">
          {[
            { id: 'deals', label: 'Pipeline', count: deals.length },
            { id: 'bookings', label: 'Bookings & holds', count: liveBookings.length + initialHolds.length },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              aria-current={activeTab === tab.id ? 'page' : undefined}
              className={`shrink-0 whitespace-nowrap py-3 px-1 border-b-2 font-medium text-sm flex items-center gap-2 ${
                activeTab === tab.id
                  ? 'border-accent text-accent'
                  : 'border-transparent text-subtle hover:text-muted hover:border-strong'
              }`}
            >
              {tab.label}
              <span
                className={`ml-1 py-0.5 px-2 rounded-full text-xs ${
                  activeTab === tab.id ? 'bg-accent-bg text-accent' : 'bg-surface-hover text-muted'
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </nav>
      </div>

      {/* Tab Panels */}
      {activeTab === 'deals' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {['enquiry', 'site_visit_scheduled', 'negotiation', 'booked'].map((stage) => {
              const stageDeals = deals.filter((d) => d.stage === stage)
              const totalVal = stageDeals.reduce((sum, d) => sum + (d.deal_value || 0), 0)
              return (
                <div key={stage} className="bg-surface-muted rounded-lg p-4 border border-default">
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                      {stage.replace(/_/g, ' ')}
                    </span>
                    <span className="text-xs bg-surface-hover text-muted px-2 py-0.5 rounded-full font-medium" title={leadCounts ? 'Leads at this stage' : 'Deals at this stage'}>
                      {leadCounts ? (leadCounts[stage] ?? 0) : stageDeals.length}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-foreground mb-3">
                    ₹{(totalVal / 100000).toFixed(1)} Lakhs
                  </div>
                  <div className="space-y-2">
                    {leadCounts && (leadCounts[stage] ?? 0) > stageDeals.length && orgSlug && (
                      <Link href={`/${orgSlug}/leads`} className="block text-[12px] font-medium text-brand hover:underline">
                        {(leadCounts[stage] ?? 0) - stageDeals.length} lead{(leadCounts[stage] ?? 0) - stageDeals.length === 1 ? '' : 's'} without a deal value →
                      </Link>
                    )}
                    {stageDeals.length === 0 ? (
                      <p className="text-xs text-subtle">No deal values yet</p>
                    ) : (
                      stageDeals.map((deal) => (
                        <div
                          key={deal.id}
                          className="bg-surface p-3 rounded shadow-xs border border-default text-xs space-y-1.5 hover:border-strong transition-colors"
                        >
                          <div className="font-semibold text-foreground leading-tight">
                            {deal.lead?.name || `Lead #${deal.lead_id.slice(0, 8)}`}
                          </div>
                          {deal.lead?.phone && (
                            <div className="text-[11px] text-subtle font-mono">
                              {deal.lead.phone}
                            </div>
                          )}
                          {deal.project?.name && (
                            <div className="text-[11px] text-accent font-medium bg-accent-bg px-1.5 py-0.5 rounded w-fit">
                              {deal.project.name}
                            </div>
                          )}
                          <div className="pt-1 border-t border-default flex justify-between items-center text-[11px]">
                            <span className="text-subtle">
                              Val: <strong className="text-foreground">₹{deal.deal_value ? deal.deal_value.toLocaleString('en-IN') : 'N/A'}</strong>
                            </span>
                            <span className="text-subtle font-medium">{deal.probability}%</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {activeTab === 'bookings' && (
        <div className="bg-surface shadow-xs rounded-lg border border-default overflow-hidden">
          <div className="px-4 py-3 bg-surface-muted border-b border-default font-medium text-sm text-muted">
            Confirmed Bookings & Active Holds
          </div>
          {initialHolds.length > 0 && (
            <div className="divide-y divide-default border-b border-default">
              <p className="px-4 pt-3 text-[11px] font-semibold uppercase tracking-wide text-subtle">On hold now · {initialHolds.length}</p>
              {initialHolds.map((h) => (
                <div key={h.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{h.unitNumber}{h.projectName ? <span className="font-normal text-subtle"> · {h.projectName}</span> : null}</p>
                    <p className="mt-0.5 text-xs text-subtle">
                      {h.leadId && orgSlug ? <Link href={`/${orgSlug}/leads/${h.leadId}`} className="text-brand hover:underline">{h.leadName ?? 'Buyer'}</Link> : <span>Buyer not recorded</span>}
                    </p>
                  </div>
                  <p className="shrink-0 text-right text-xs text-warning">{h.expiresAt ? `Releases ${new Date(h.expiresAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : 'No expiry set'}</p>
                </div>
              ))}
            </div>
          )}
          <div className="divide-y divide-default">
            {bookings.length === 0 ? (
              <EmptyState
                compact
                icon={BookmarkCheck}
                title="No bookings recorded yet"
                description="Book a unit from inventory, or convert an active hold."
                action={orgSlug ? <Link href={`/${orgSlug}/inventory`} className="btn-primary inline-flex min-h-11 items-center rounded-full bg-brand px-4 text-[13px] font-semibold text-brand-foreground hover:bg-brand-hover">+ New booking from inventory</Link> : undefined}
              />
            ) : (
              bookings.map((b) => (
                <div key={b.id} className="p-4 flex items-center justify-between hover:bg-surface-muted">
                  <div>
                    <div className="text-sm font-semibold text-foreground">
                      Booking #{b.booking_number}
                    </div>
                    <div className="text-xs text-subtle mt-0.5">
                      Plan: {b.payment_plan} | Date: {b.booking_date}
                      {!isLiveBooking(b.status) && <StatusPill tone="neutral" className="ml-2 capitalize">{b.status}</StatusPill>}
                      {b.source === 'reconciled' && <span className="ml-2 text-warning">· Reconciled from inventory — add the buyer and token</span>}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-medium text-foreground">
                      ₹{b.total_amount.toLocaleString('en-IN')}
                    </div>
                    <div className="text-xs text-success">
                      Paid: ₹{b.booking_amount_received.toLocaleString('en-IN')}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

    </div>
  )
}
