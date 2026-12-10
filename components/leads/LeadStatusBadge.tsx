// components/leads/LeadStatusBadge.tsx
import { StatusPill } from '@/components/ui/badge'
import type { LeadStatus } from '@/types/app'

type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info'

const STATUS_CONFIG: Record<LeadStatus, { label: string; tone: Tone }> = {
  new: { label: 'New', tone: 'brand' },
  contacted: { label: 'Contacted', tone: 'info' },
  qualified: { label: 'Qualified', tone: 'info' },
  site_visit_scheduled: { label: 'Visit Scheduled', tone: 'warning' },
  site_visited: { label: 'Site Visited', tone: 'warning' },
  negotiation: { label: 'Negotiation', tone: 'warning' },
  booked: { label: 'Booked', tone: 'success' },
  lost: { label: 'Lost', tone: 'danger' },
  junk: { label: 'Junk', tone: 'neutral' },
}

interface LeadStatusBadgeProps {
  status: LeadStatus
  className?: string
}

export function LeadStatusBadge({ status, className }: LeadStatusBadgeProps) {
  const config = STATUS_CONFIG[status] ?? STATUS_CONFIG.new
  return (
    <StatusPill tone={config.tone} className={className}>
      {config.label}
    </StatusPill>
  )
}
