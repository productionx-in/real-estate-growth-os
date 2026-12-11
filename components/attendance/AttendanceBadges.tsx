// Badges shared by the attendance screens. Colour is never the only signal: every badge carries its words.
import { AlertTriangle, Check, MapPin, MapPinOff, X } from 'lucide-react'
import { Badge } from '@/components/ui'
import { APPROVAL_LABEL, GEO_LABEL, SYNC_LABEL, formatDistance, type ApprovalStatus, type GeoStatus, type SyncStatus } from '@/lib/attendance'

export function GeoBadge({ status, distanceM }: { status: GeoStatus; distanceM: number | null }) {
  const tone = status === 'in_zone' ? 'success' : status === 'out_of_zone' ? 'warning' : 'danger'
  const Icon = status === 'in_zone' ? MapPin : status === 'out_of_zone' ? AlertTriangle : MapPinOff
  return (
    <Badge tone={tone}>
      <Icon aria-hidden className="size-3" />
      {GEO_LABEL[status]}{status === 'out_of_zone' && distanceM != null ? ` · ${formatDistance(distanceM)} away` : ''}
    </Badge>
  )
}

export function ApprovalBadge({ status }: { status: ApprovalStatus }) {
  const tone = status === 'approved' ? 'success' : status === 'rejected' ? 'danger' : 'warning'
  return <Badge tone={tone}>{status === 'approved' && <Check aria-hidden className="size-3" />}{status === 'rejected' && <X aria-hidden className="size-3" />}{APPROVAL_LABEL[status]}</Badge>
}

export function SyncBadge({ status }: { status: SyncStatus }) {
  if (status === 'not_synced') return null
  return <Badge tone={status === 'synced' ? 'info' : status === 'queued' ? 'brand' : 'danger'}>{SYNC_LABEL[status]}</Badge>
}
