// app/api/inventory/[inventoryId]/quote/route.ts — what a quote for this unit starts from: its area and rate, and the
// workspace's standard charges and taxes, and the PLC that applies to this unit (Settings → Calculators). Any member who can see inventory.
import { unitPremiums } from '@/lib/calculators/plc'
import { NextResponse, type NextRequest } from 'next/server'
import { authorizeInventoryAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { createServiceClient } from '@/lib/supabase/server'
import { getWorkspaceSettings } from '@/lib/dal/workspace-settings'

export async function GET(request: NextRequest, { params }: { params: Promise<{ inventoryId: string }> }) {
  const { inventoryId } = await params
  const auth = await authorizeInventoryAccess(inventoryId)
  if (!auth.success) return auth.response
  const { item, orgId } = auth.context
  { const gate = await requireModule(orgId, 'inventory'); if (gate) return gate }
  const [{ data: u }, settings, { data: project }] = await Promise.all([
    createServiceClient().from('inventory_items').select('unit_number, area_value, area_unit, plot_area, base_rate, total_price, floor_number, is_corner_plot, facing').eq('id', item.id).maybeSingle(),
    getWorkspaceSettings(orgId),
    createServiceClient().from('projects').select('name').eq('id', item.project_id).maybeSingle(),
  ])
  if (!u) return NextResponse.json({ error: 'Unit not found' }, { status: 404 })
  const area = Number(u.area_value ?? u.plot_area ?? 0)
  const rate = Number(u.base_rate ?? 0) || (area > 0 && u.total_price ? Math.round(Number(u.total_price) / area) : 0)
  const c = settings.calculators
  // A tower unit whose floor is only in its number ("A-1402") can still carry floor rise: the Tower view passes it.
  const fq = Number(request.nextUrl.searchParams.get('floor'))
  const floor = u.floor_number ?? (Number.isInteger(fq) && request.nextUrl.searchParams.get('floor') !== null && fq >= -5 && fq <= 300 ? fq : null)
  return NextResponse.json({
    unit: { id: item.id, unitNumber: u.unit_number, projectName: project?.name ?? '', area, areaUnit: u.area_unit ?? 'sqft', rate, floor, corner: u.is_corner_plot === true, facing: u.facing ?? null },
    // This unit's preferential location charges under the workspace's PLC rules (corner, facing, floor rise).
    premiums: unitPremiums({ isCorner: u.is_corner_plot === true, facing: u.facing ?? null, floor }, c.plc),
    settings: { gstPct: c.gstPct, stampDutyPct: c.stampDutyPct, registrationPct: c.registrationPct, charges: c.charges },
  })
}
