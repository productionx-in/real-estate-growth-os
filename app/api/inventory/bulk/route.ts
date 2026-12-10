// app/api/inventory/bulk/route.ts — act on many units at once. Delete: owners and admins (units still in use are
// skipped with the reason, never forced). Change category, type or facing: owners, admins and managers. Every unit is scoped
// to the caller's workspace.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { auditMember } from '@/lib/dal/org-audit'
import { bulkDeleteUnits, bulkEditUnits } from '@/lib/dal/unit-delete'
import { FACINGS } from '@/lib/inventory/facing'

const Ids = z.array(z.string().uuid()).min(1).max(500)
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('delete'), orgId: z.string().uuid(), ids: Ids }),
  z.object({
    action: z.literal('edit'), orgId: z.string().uuid(), ids: Ids,
    category: z.enum(['apartments', 'plotted_developments', 'commercial_sale', 'villas_gated_communities', 'mixed_use']).optional(),
    bhk_config: z.string().max(50).nullable().optional(),
    commercial_asset_type: z.string().max(80).nullable().optional(),
    facing: z.enum(FACINGS).nullable().optional(),
  }).refine((b) => b.category !== undefined || b.bhk_config !== undefined || b.commercial_asset_type !== undefined || b.facing !== undefined, 'Nothing to change'),
])

export async function POST(request: NextRequest) {
  try {
    const parsed = Body.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 })
    const b = parsed.data
    const auth = await authorizeOrgAccess(b.orgId, b.action === 'delete' ? ['owner', 'admin'] : ['owner', 'admin', 'manager'])
    if (!auth.success) return auth.response
    { const gate = await requireModule(b.orgId, 'inventory'); if (gate) return gate }

    if (b.action === 'delete') {
      const r = await bulkDeleteUnits(b.orgId, b.ids, auth.context.profile.id)
      return NextResponse.json(r)
    }
    const r = await bulkEditUnits(b.orgId, b.ids, { category: b.category, bhk_config: b.bhk_config, commercial_asset_type: b.commercial_asset_type, facing: b.facing })
    if (r.updated) {
      await auditMember(request, auth.context, b.orgId, 'inventory.bulk_updated', { type: 'inventory_item', id: null }, {
        count: r.updated, category: b.category ?? null, bhk_config: b.bhk_config ?? null, commercial_asset_type: b.commercial_asset_type ?? null, facing: b.facing ?? null,
      }).catch(() => {})
    }
    return NextResponse.json(r)
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
