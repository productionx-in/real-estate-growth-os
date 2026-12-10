'use client'
// components/inventory/InventoryStatusBadge.tsx
import { Badge, StatusPill } from '@/components/ui/badge'
import { useStatusLabels } from '@/components/settings/WorkspacePrefs'
import type { UnitStatus } from '@/lib/settings/workspace'
import {
  INVENTORY_STATUS_LABELS,
  type InventoryStatus,
} from '@/types/inventory'

interface InventoryStatusBadgeProps {
  status: InventoryStatus
  className?: string
  showDot?: boolean
}

const TONE = {
  available: 'success',
  on_hold: 'warning',
  booked: 'info',
  sold: 'brand',
  blocked: 'neutral',
} as const

export function InventoryStatusBadge({
  status,
  className,
  showDot = true,
}: InventoryStatusBadgeProps) {
  const label = useStatusLabels()[status as UnitStatus] ?? INVENTORY_STATUS_LABELS[status] ?? status
  const tone = TONE[status] ?? 'neutral'
  return showDot ? (
    <StatusPill tone={tone} className={className}>{label}</StatusPill>
  ) : (
    <Badge tone={tone} className={className}>{label}</Badge>
  )
}
