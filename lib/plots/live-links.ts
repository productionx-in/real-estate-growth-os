// lib/plots/live-links.ts — the one answer to "which plot is which unit" on a live map (20260137,
// plot_map_live_links): the published version's shapes when the map has one, otherwise the uploaded SVG's links.
// Server only: service role. Buyers and partners never query this or the base tables — public pages ask the server,
// which resolves the map from its share token first.
import type { SupabaseClient } from '@supabase/supabase-js'

export interface LiveLink { layoutId: string; label: string; unitId: string }

type Rpc = { rpc: (fn: 'plot_map_live_links', args: { p_layouts: string[] }) => PromiseLike<{ data: { layout_id: string; label: string; unit_id: string }[] | null; error: { message: string } | null }> }

/** Live links for these maps (any number; asked in chunks). An error reads as no links, never as someone else's. */
export async function liveLinks(db: SupabaseClient | unknown, layoutIds: string[]): Promise<LiveLink[]> {
  const ids = [...new Set(layoutIds)].filter((id) => /^[0-9a-f-]{36}$/i.test(id))
  const out: LiveLink[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await (db as Rpc).rpc('plot_map_live_links', { p_layouts: ids.slice(i, i + 200) })
    if (error) continue
    for (const r of data ?? []) out.push({ layoutId: r.layout_id, label: r.label, unitId: r.unit_id })
  }
  return out
}
