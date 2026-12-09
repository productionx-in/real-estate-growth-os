// lib/dal/tower-view.ts — what the customer's Tower view reads (server only): the project's tower units from
// inventory, and the live typical floor plans bound to floor ranges (20260140). Every read is scoped to the
// organisation and project; floor-plan geometry comes from the published version only.
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/lib/supabase/server'
import { publishedVersionGeometry, versionImageUrl } from '@/lib/dal/plot-map-publishing'
import type { LayoutLabel, LayoutShape } from '@/lib/plots/svg'
import type { TowerUnit } from '@/lib/plots/towers'

const db = () => createServiceClient() as unknown as SupabaseClient

type Row = { id: string; unit_number: string; status: string; category: string; tower_name: string | null; floor_number: number | null; area_value: number | null; plot_area: number | null; area_unit: string | null; facing: string | null; is_corner_plot: boolean | null; bhk_config: string | null; total_price: number | null; base_rate: number | null }

/** The project's units that may sit in a tower (the page decides which really do, with buildTowers). */
export async function listTowerUnits(orgId: string, projectId: string, withPrice: boolean): Promise<TowerUnit[]> {
  const out: TowerUnit[] = []
  for (let from = 0; from < 20_000; from += 1000) {
    const { data } = await db().from('inventory_items')
      .select('id, unit_number, status, category, tower_name, floor_number, area_value, plot_area, area_unit, facing, is_corner_plot, bhk_config, total_price, base_rate')
      .eq('org_id', orgId).eq('project_id', projectId).order('unit_number').range(from, from + 999)
    const rows = (data ?? []) as Row[]
    for (const u of rows) out.push({
      id: u.id, unitNumber: u.unit_number, status: u.status, category: u.category, towerName: u.tower_name, floorNumber: u.floor_number,
      area: u.area_value ?? u.plot_area, areaUnit: u.area_unit, facing: u.facing, corner: u.is_corner_plot === true, bhk: u.bhk_config,
      price: withPrice ? u.total_price : null, rate: withPrice && u.base_rate != null ? Number(u.base_rate) : null,
    })
    if (rows.length < 1000) break
  }
  return out
}

export interface FloorPlanLayer {
  layoutId: string; versionId: string; name: string; tower: string; floorFrom: number; floorTo: number
  viewBox: string; shapes: LayoutShape[]; labels: LayoutLabel[]; image: { href: string; width: number; height: number }
}

/** Published tower floor plans of a project (a map that is live and marked as a tower floor plan). */
export async function listFloorPlans(orgId: string, projectId: string): Promise<FloorPlanLayer[]> {
  const { data: layouts } = await db().from('plot_layouts').select('id, name, published_version_id').eq('org_id', orgId).eq('project_id', projectId).eq('status', 'published').not('published_version_id', 'is', null)
  const ids = ((layouts ?? []) as { published_version_id: string }[]).map((l) => l.published_version_id)
  if (!ids.length) return []
  const { data: vers } = await db().from('plot_map_versions').select('id, layout_id, view_type, tower_name, floor_from, floor_to').eq('org_id', orgId).eq('project_id', projectId).eq('view_type', 'tower_floor_plan').in('id', ids)
  const out: FloorPlanLayer[] = []
  for (const v of (vers ?? []) as { id: string; layout_id: string; tower_name: string | null; floor_from: number | null; floor_to: number | null }[]) {
    if (!v.tower_name || v.floor_from == null || v.floor_to == null) continue
    const g = await publishedVersionGeometry(orgId, v.id)
    if (!g) continue
    const name = ((layouts ?? []) as { id: string; name: string }[]).find((l) => l.id === v.layout_id)?.name ?? 'Floor plan'
    out.push({
      layoutId: v.layout_id, versionId: v.id, name, tower: v.tower_name, floorFrom: v.floor_from, floorTo: v.floor_to,
      viewBox: g.viewBox, shapes: g.shapes as unknown as LayoutShape[], labels: g.labels, image: { href: (await versionImageUrl(g.image.path)) ?? '', width: g.image.width, height: g.image.height },
    })
  }
  return out
}
