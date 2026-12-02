// app/api/inventory/[inventoryId]/status/route.ts
// Secure Inventory status transitions: Enforces state machine, audit logging, and RBAC. On Hold needs a buyer and
// creates a hold record; Booked goes through the bookings route (one source of truth, 20260120).
import { NextResponse, type NextRequest } from 'next/server'
import { InventoryStatusChangeSchema } from '@/lib/validations/inventory'
import { holdUnit, transitionInventoryStatus } from '@/lib/dal/inventory'
import { authorizeSalesLead } from '@/lib/sales/auth'
import { authorizeInventoryAccess } from '@/lib/auth/tenant'
import type { MemberRole } from '@/types/database'
import { requireModule } from '@/lib/auth/entitlements'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ inventoryId: string }> }
) {
  try {
    const { inventoryId } = await params

    const body = await request.json()
    const parsed = InventoryStatusChangeSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    // Role check: Minimum role required
    const requiredRoles: MemberRole[] = ['booked', 'sold', 'blocked'].includes(parsed.data.new_status)
      ? ['owner', 'admin', 'manager']
      : ['owner', 'admin', 'manager', 'team_lead', 'sales_exec']

    const authResult = await authorizeInventoryAccess(inventoryId, requiredRoles)
    if (!authResult.success) {
      return authResult.response
    }
    { const gate = await requireModule(authResult.context.orgId, 'inventory'); if (gate) return gate }

    // Holds and bookings are records with a buyer (20260120): a hold goes through hold_unit_atomic for a lead the caller
    // works; a booking goes through /api/sales/bookings (token amount, buyer, approver), never a bare status change.
    if (parsed.data.new_status === 'booked') {
      return NextResponse.json({ error: 'Book a unit with its buyer and token amount (Sales → booking), not a status change.', code: 'USE_BOOKING' }, { status: 400 })
    }
    if (parsed.data.new_status === 'on_hold') {
      if (!parsed.data.lead_id) return NextResponse.json({ error: 'Choose the buyer this unit is held for.', fields: { lead_id: 'Required' } }, { status: 400 })
      { const denied = await authorizeSalesLead(authResult.context.orgId, parsed.data.lead_id); if (denied) return denied }
      const held = await holdUnit(inventoryId, parsed.data.lead_id, authResult.context.user.id, parsed.data.hold_hours, parsed.data.note ?? parsed.data.reason)
      if (!held.success) return NextResponse.json({ error: held.error }, { status: held.status })
      return NextResponse.json({ success: true, item: held.item, hold: held.hold })
    }

    const result = await transitionInventoryStatus(
      inventoryId,
      parsed.data,
      authResult.context.user.id
    )

    if (result.error || !result.success) {
      const status = 'isConflict' in result && result.isConflict ? 409 : 400
      return NextResponse.json({ error: result.error }, { status })
    }

    return NextResponse.json({ success: true, item: result.item })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
