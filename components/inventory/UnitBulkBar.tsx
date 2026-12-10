'use client'
// components/inventory/UnitBulkBar.tsx — actions on the units ticked in the inventory table. Delete (owners and admins):
// units still in use are skipped with the reason and a link to the booking; plot-map shapes linked to a deleted unit
// stay on the map, unlinked. Change category, type or facing (owners, admins, managers). The server checks every rule again.
import { useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { Trash2, Tags, X } from 'lucide-react'
import { Button, Field, Input, Select } from '@/components/ui'
import { Dialog, DialogClose, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { toast } from '@/components/ui/toast'
import { PROJECT_CATEGORY_LABELS } from '@/types/inventory'
import { FACINGS } from '@/lib/inventory/facing'

type Skipped = { id: string; unit: string; message: string; bookingId?: string }

export function UnitBulkBar({ orgId, ids, canDelete, canEdit, onClear, onDone }: {
  orgId: string; ids: string[]; canDelete: boolean; canEdit: boolean; onClear: () => void; onDone?: () => void
}) {
  const router = useRouter()
  const { orgSlug } = useParams<{ orgSlug: string }>()
  const [mode, setMode] = useState<null | 'delete' | 'edit'>(null)
  const [busy, setBusy] = useState(false)
  const [skipped, setSkipped] = useState<Skipped[] | null>(null)
  const [category, setCategory] = useState('')
  const [bhk, setBhk] = useState('')
  const [assetType, setAssetType] = useState('')
  /** '' keeps each unit's facing; '-' clears it. */
  const [facing, setFacing] = useState('')
  if (!ids.length) return null

  async function run(body: Record<string, unknown>) {
    setBusy(true)
    try {
      const res = await fetch('/api/inventory/bulk', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orgId, ids, ...body }),
      })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(out.error ?? 'Could not complete the action.'); return }
      const done = body.action === 'delete'
        ? `${out.deleted + out.archived} unit${out.deleted + out.archived === 1 ? '' : 's'} deleted${out.unlinkedShapes ? ` · ${out.unlinkedShapes} map shape${out.unlinkedShapes === 1 ? '' : 's'} unlinked` : ''}`
        : `${out.updated} unit${out.updated === 1 ? '' : 's'} updated`
      toast.success(done)
      setSkipped(out.skipped?.length ? out.skipped : null)
      if (!out.skipped?.length) setMode(null)
      onClear(); onDone?.(); router.refresh()
    } catch { toast.error('Network error. Please try again.') } finally { setBusy(false) }
  }

  return (
    <>
      <div role="region" aria-label="Selected units"
        className="sticky bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 mx-auto mt-3 flex w-full max-w-2xl flex-wrap items-center gap-2 rounded-2xl border border-default bg-surface p-2 pl-4 [box-shadow:var(--shadow-xl)]">
        <span className="text-[13px] font-semibold text-foreground">{ids.length} selected</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canEdit && <Button size="sm" variant="secondary" onClick={() => { setSkipped(null); setMode('edit') }}><Tags aria-hidden />Change category, type or facing</Button>}
          {canDelete && <Button size="sm" variant="danger" onClick={() => { setSkipped(null); setMode('delete') }}><Trash2 aria-hidden />Delete</Button>}
          <Button size="icon" variant="ghost" aria-label="Clear selection" onClick={onClear}><X aria-hidden /></Button>
        </div>
      </div>

      <Dialog open={mode !== null} onOpenChange={(o) => { if (!o) { setMode(null); setSkipped(null) } }}>
        {mode === 'delete' && (
          <DialogContent title={skipped ? 'Some units were not deleted' : `Delete ${ids.length} unit${ids.length === 1 ? '' : 's'}?`}
            description={skipped ? undefined : 'Units with an active booking, hold or blocking, and sold units, are skipped. Units linked to a plot map are unlinked; the shapes stay on the map. Units with past bookings are archived so the booking history keeps them.'}>
            {skipped ? <SkippedList items={skipped} orgSlug={orgSlug} /> : null}
            <DialogFooter>
              <DialogClose asChild><Button variant="secondary">{skipped ? 'Close' : 'Cancel'}</Button></DialogClose>
              {!skipped && <Button variant="danger" disabled={busy} onClick={() => run({ action: 'delete' })}>{busy ? 'Deleting…' : 'Delete units'}</Button>}
            </DialogFooter>
          </DialogContent>
        )}
        {mode === 'edit' && (
          <DialogContent title={skipped ? 'Some units were not changed' : `Change ${ids.length} unit${ids.length === 1 ? '' : 's'}`}
            description={skipped ? undefined : 'Leave a field empty to keep it as it is. A unit can take a different category only in a mixed-use project.'}>
            {skipped ? <SkippedList items={skipped} orgSlug={orgSlug} /> : (
              <div className="space-y-3">
                <Field label="Category">
                  <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                    <option value="">Keep as it is</option>
                    {Object.entries(PROJECT_CATEGORY_LABELS).filter(([k]) => k !== 'mixed_use').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                </Field>
                <Field label="Configuration (e.g. 2 BHK)"><Input value={bhk} maxLength={50} onChange={(e) => setBhk(e.target.value)} /></Field>
                <Field label="Commercial type (e.g. Office, Shop)"><Input value={assetType} maxLength={80} onChange={(e) => setAssetType(e.target.value)} /></Field>
                <Field label="Facing" hint="Tick the units that share a facing (for example one row of plots), then set it here.">
                  <Select value={facing} onChange={(e) => setFacing(e.target.value)}>
                    <option value="">Keep as it is</option>
                    {FACINGS.map((f) => <option key={f} value={f}>{f} facing</option>)}
                    <option value="-">Clear the facing</option>
                  </Select>
                </Field>
              </div>
            )}
            <DialogFooter>
              <DialogClose asChild><Button variant="secondary">{skipped ? 'Close' : 'Cancel'}</Button></DialogClose>
              {!skipped && (
                <Button disabled={busy || (!category && !bhk.trim() && !assetType.trim() && !facing)}
                  onClick={() => run({ action: 'edit', ...(category ? { category } : {}), ...(bhk.trim() ? { bhk_config: bhk.trim() } : {}), ...(assetType.trim() ? { commercial_asset_type: assetType.trim() } : {}), ...(facing ? { facing: facing === '-' ? null : facing } : {}) })}>
                  {busy ? 'Saving…' : 'Apply'}
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}

function SkippedList({ items, orgSlug }: { items: Skipped[]; orgSlug: string }) {
  return (
    <ul className="max-h-64 space-y-2 overflow-y-auto text-[13px]">
      {items.map((s) => (
        <li key={s.id} className="rounded-lg border border-default bg-surface-muted px-3 py-2">
          <span className="text-foreground">{s.message}</span>
          {s.bookingId && <Link href={`/${orgSlug}/sales?tab=bookings`} className="ml-2 font-medium text-brand hover:underline">View booking →</Link>}
        </li>
      ))}
    </ul>
  )
}
