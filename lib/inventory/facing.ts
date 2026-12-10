// lib/inventory/facing.ts — the eight facings a unit can have, and quick ways to give a run of new units their own facing
// (plot rows usually alternate: one row faces East, the row behind it faces West).
export const FACINGS = ['East', 'West', 'North', 'South', 'North-East', 'North-West', 'South-East', 'South-West'] as const
export type FacingName = (typeof FACINGS)[number]
export const isFacing = (v: unknown): v is FacingName => typeof v === 'string' && (FACINGS as readonly string[]).includes(v)

export type FacingPattern =
  | { kind: 'all'; facing: FacingName }
  /** A, B, A, B … unit by unit. */
  | { kind: 'alternate'; a: FacingName; b: FacingName }
  /** `run` units facing A, then `run` facing B, and so on (back-to-back rows of plots). */
  | { kind: 'rows'; a: FacingName; b: FacingName; run: number }

/** One facing per unit, in order, for `n` units. */
export function fillFacings(n: number, p: FacingPattern): FacingName[] {
  const out: FacingName[] = []
  for (let i = 0; i < n; i++) {
    if (p.kind === 'all') out.push(p.facing)
    else if (p.kind === 'alternate') out.push(i % 2 ? p.b : p.a)
    else out.push(Math.floor(i / Math.max(1, Math.floor(p.run))) % 2 ? p.b : p.a)
  }
  return out
}

/** Rows for the import with each unit's own facing (by unit number) put over the shared one. Unknown values are ignored. */
export function applyFacings<T extends { unit_number?: unknown }>(rows: T[], perUnit: Record<string, string>): (T & { facing?: string })[] {
  return rows.map((r) => {
    const f = typeof r.unit_number === 'string' ? perUnit[r.unit_number] : undefined
    return isFacing(f) ? { ...r, facing: f } : r
  })
}
