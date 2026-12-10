'use client'
// components/gallery/TypologyAdmin.tsx — owners, admins and managers build the typology packs of a project once:
// a unit type (e.g. "3 BHK · Type A"), its floor tabs with a plan picture each, the Room Specifications, and which
// units use it. Plans go straight to private storage on a one-time signed URL; the server checks and resizes them.
import { EmptyState } from '@/components/ui/empty-state'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ImagePlus, MapPin, Plus, RotateCw, Trash2 } from 'lucide-react'
import { Alert, Button } from '@/components/ui'
import { createClient } from '@/lib/supabase/client'
import { GALLERY_BUCKET, GALLERY_LIMITS } from '@/lib/plots/gallery'
import { DEFAULT_FLOOR_LABELS, TYPOLOGY_LIMITS, naturalCompare, pinFromPoint } from '@/lib/plots/typology'
import type { Pack } from '@/lib/plots/typology-server'

export interface AdminUnit { id: string; unitNumber: string; visualTypeId: string | null }
interface RoomDraft { name: string; dimensions: string; area: string; note: string; pin: { x: number; y: number } | null }
export type PlanPreviews = Record<string, { url: string; width: number; height: number }>

const field = 'min-h-10 w-full rounded-md border border-default bg-surface px-3 text-[13px] text-foreground placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand'

export function TypologyAdmin({ orgId, projectId, packs, units, plans = {} }: { orgId: string; projectId: string; packs: Pack[]; units: AdminUnit[]; plans?: PlanPreviews }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')

  async function call(body: Record<string, unknown>) {
    const res = await fetch('/api/plot-maps/gallery/packs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, projectId, ...body }) })
    const out = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(out.error ?? 'Something went wrong. Please try again.')
    return out
  }
  async function run(key: string, body: Record<string, unknown>, after?: () => void) {
    setBusy(key); setError(null)
    try { await call(body); after?.(); router.refresh() } catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }
  async function uploadPlan(visualId: string, floorId: string, file: File) {
    setError(null)
    if (file.size > GALLERY_LIMITS.uploadBytes) return setError('The picture is larger than 16 MB.')
    setBusy(`plan:${floorId}`)
    try {
      const ticket = await call({ action: 'startPlan' })
      const { error: upErr } = await createClient().storage.from(GALLERY_BUCKET).uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: 'application/octet-stream' })
      if (upErr) throw new Error('The upload did not go through. Please try again.')
      await call({ action: 'finishPlan', visualId, floorId, path: ticket.path })
      router.refresh()
    } catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }

  async function uploadTurntable(visualId: string, files: File[]) {
    setError(null)
    const { min, max } = TYPOLOGY_LIMITS.turntableFrames
    if (files.length < min || files.length > max) return setError(`Choose ${min} to ${max} pictures for a turn-around; you chose ${files.length}.`)
    if (files.some((f) => f.size > GALLERY_LIMITS.uploadBytes)) return setError('A picture is larger than 16 MB.')
    setBusy(`turn:${visualId}`)
    try {
      const items: { path: string; name: string }[] = []
      for (const file of files) {
        const ticket = await call({ action: 'startPlan' })
        const { error: upErr } = await createClient().storage.from(GALLERY_BUCKET).uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: 'application/octet-stream' })
        if (upErr) throw new Error('An upload did not go through. Please try again.')
        items.push({ path: ticket.path, name: file.name })
      }
      await call({ action: 'finishTurntable', visualId, items })
      router.refresh()
    } catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }

  return (
    <section aria-label="Unit type visuals" className="surface-raised space-y-4 rounded-xl border border-default bg-surface p-4">
      <div>
        <h3 className="text-[14px] font-semibold text-foreground">Unit types</h3>
        <p className="mt-0.5 text-[12px] text-muted">Upload the plans once per type. Every unit set to that type shows them, with Ground / First / Terrace tabs and Room Specifications.</p>
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void run('create', { action: 'create', name }, () => setName('')) }}>
        <label className="sr-only" htmlFor="pack-name">New unit type name</label>
        <input id="pack-name" className={`${field} max-w-xs`} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. 3 BHK · Type A" />
        <Button type="submit" size="sm" loading={busy === 'create'} disabled={busy !== null || !name.trim()}><Plus aria-hidden /> Add unit type</Button>
      </form>
      {error && <Alert tone="danger">{error}</Alert>}
      {packs.length === 0 && <EmptyState compact icon={ImagePlus} title="No unit types yet" description="Add one to upload its floor plans." />}
      {packs.map((p) => (
        <PackEditor key={p.id} pack={p} units={units} plans={plans} busy={busy} onRun={run} onUpload={uploadPlan} onTurntable={uploadTurntable} />
      ))}
    </section>
  )
}

function PackEditor({ pack, units, plans, busy, onRun, onUpload, onTurntable }: {
  pack: Pack; units: AdminUnit[]; plans: PlanPreviews; busy: string | null
  onTurntable: (visualId: string, files: File[]) => Promise<void>
  onRun: (key: string, body: Record<string, unknown>, after?: () => void) => Promise<void>
  onUpload: (visualId: string, floorId: string, file: File) => Promise<void>
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [floorLabel, setFloorLabel] = useState('')
  const free = DEFAULT_FLOOR_LABELS.filter((l) => !pack.floors.some((f) => f.label.toLowerCase() === l.toLowerCase()))
  const turn = useRef<HTMLInputElement>(null)
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <details className="rounded-lg border border-default">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 text-[13px] font-medium text-foreground">
        <span>{pack.name}</span>
        <span className="text-[12px] font-normal text-muted tabular-nums">{pack.floors.length} floor{pack.floors.length === 1 ? '' : 's'} · {pack.unitCount} unit{pack.unitCount === 1 ? '' : 's'}</span>
      </summary>
      <div className="space-y-4 border-t border-default p-3">
        <div className="space-y-3">
          {pack.floors.map((f) => <FloorEditor key={f.id} packId={pack.id} floor={f} preview={plans[f.id] ?? null} busy={busy} onRun={onRun} onUpload={onUpload} />)}
          {pack.floors.length < TYPOLOGY_LIMITS.floorsPerPack && (
            <div className="flex flex-wrap items-center gap-2">
              {free.map((l) => <Button key={l} size="sm" variant="secondary" disabled={busy !== null} onClick={() => void onRun(`floor:${pack.id}`, { action: 'addFloor', visualId: pack.id, label: l })}><Plus aria-hidden /> {l}</Button>)}
              <input aria-label="Custom floor name" className={`${field} max-w-[11rem]`} value={floorLabel} maxLength={24} placeholder="Other floor" onChange={(e) => setFloorLabel(e.target.value)} />
              <Button size="sm" variant="secondary" disabled={busy !== null || !floorLabel.trim()} onClick={() => void onRun(`floor:${pack.id}`, { action: 'addFloor', visualId: pack.id, label: floorLabel }, () => setFloorLabel(''))}>Add</Button>
            </div>
          )}
        </div>

        <div className="space-y-2 border-t border-default pt-3">
          <p className="flex items-center gap-1.5 text-[13px] font-medium text-foreground"><RotateCw aria-hidden className="size-4" /> 360° turn-around</p>
          <p className="text-[12px] text-muted">{pack.viewMode === 'turntable' && pack.frameCount ? `${pack.frameCount} frames stored. Buyers can drag to spin it.` : `Optional. Choose ${TYPOLOGY_LIMITS.turntableFrames.min} to ${TYPOLOGY_LIMITS.turntableFrames.max} renders of the same view, one per angle, named in order (view-01, view-02…).`}</p>
          <div className="flex flex-wrap gap-2">
            <input ref={turn} type="file" multiple accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label={`Choose turn-around pictures for ${pack.name}`}
              onChange={(e) => { const fs = [...(e.target.files ?? [])].sort((a, b) => naturalCompare(a.name, b.name)); if (fs.length) void onTurntable(pack.id, fs); e.target.value = '' }} />
            <Button size="sm" variant="secondary" loading={busy === `turn:${pack.id}`} disabled={busy !== null} onClick={() => turn.current?.click()}><RotateCw aria-hidden /> {pack.viewMode === 'turntable' ? 'Replace turn-around' : 'Upload turn-around'}</Button>
            {pack.viewMode === 'turntable' && <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => { if (window.confirm('Remove the turn-around? The floor plans stay.')) void onRun(`turn:${pack.id}`, { action: 'clearTurntable', visualId: pack.id }) }}><Trash2 aria-hidden /> Remove</Button>}
          </div>
        </div>

        <fieldset className="space-y-2 border-t border-default pt-3">
          <legend className="text-[13px] font-medium text-foreground">Units of this type</legend>
          {units.length === 0 ? <p className="text-[12px] text-muted">This project has no units yet.</p> : (
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {units.map((u) => {
                const on = picked.has(u.id), here = u.visualTypeId === pack.id
                return (
                  <label key={u.id} className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] ${on ? 'border-transparent bg-foreground text-background' : here ? 'border-brand text-brand' : 'border-default text-muted'}`}>
                    <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(u.id)} />
                    {u.unitNumber}{here && !on ? ' ✓' : ''}
                  </label>
                )
              })}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy !== null || picked.size === 0} loading={busy === `assign:${pack.id}`} onClick={() => void onRun(`assign:${pack.id}`, { action: 'assign', visualId: pack.id, unitIds: [...picked] }, () => setPicked(new Set()))}>Set {picked.size || ''} selected to this type</Button>
            <Button size="sm" variant="ghost" disabled={busy !== null || picked.size === 0} onClick={() => void onRun(`assign:${pack.id}`, { action: 'assign', visualId: null, unitIds: [...picked] }, () => setPicked(new Set()))}>Clear type from selected</Button>
          </div>
        </fieldset>

        <div className="border-t border-default pt-3">
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => { if (window.confirm(`Delete “${pack.name}” and its plans? Units using it will show no plans.`)) void onRun(`del:${pack.id}`, { action: 'delete', visualId: pack.id }) }}><Trash2 aria-hidden /> Delete this unit type</Button>
        </div>
      </div>
    </details>
  )
}

function FloorEditor({ packId, floor, preview, busy, onRun, onUpload }: {
  packId: string; floor: Pack['floors'][number]; preview: PlanPreviews[string] | null; busy: string | null
  onRun: (key: string, body: Record<string, unknown>, after?: () => void) => Promise<void>
  onUpload: (visualId: string, floorId: string, file: File) => Promise<void>
}) {
  const input = useRef<HTMLInputElement>(null)
  const [rooms, setRooms] = useState<RoomDraft[]>(() => floor.rooms.map((r) => ({ name: r.name, dimensions: r.dimensions ?? '', area: r.areaSqft ? String(r.areaSqft) : '', note: r.note ?? '', pin: r.pin })))
  const [placing, setPlacing] = useState<number | null>(null)
  const set = (i: number, k: Exclude<keyof RoomDraft, 'pin'>, v: string) => setRooms((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const save = () => onRun(`rooms:${floor.id}`, {
    action: 'setRooms', visualId: packId, floorId: floor.id,
    rooms: rooms.filter((r) => r.name.trim()).map((r) => ({ name: r.name, dimensions: r.dimensions || null, areaSqft: r.area ? Number(r.area) : null, note: r.note || null, pin: r.pin })),
  })
  return (
    <div className="space-y-2 rounded-md bg-surface-hover p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-foreground">{floor.label}</p>
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label={`Choose the ${floor.label} plan`}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void onUpload(packId, floor.id, f); e.target.value = '' }} />
          <Button size="sm" variant="secondary" loading={busy === `plan:${floor.id}`} disabled={busy !== null} onClick={() => input.current?.click()}><ImagePlus aria-hidden /> {floor.plan ? 'Replace plan' : 'Upload plan'}</Button>
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => { if (window.confirm(`Remove the ${floor.label} floor?`)) void onRun(`rm:${floor.id}`, { action: 'removeFloor', visualId: packId, floorId: floor.id }) }}><Trash2 aria-hidden /> Remove</Button>
        </div>
      </div>
      <p className="text-[12px] text-muted">{floor.plan ? `Plan stored (${floor.plan.width} × ${floor.plan.height}).` : 'No plan yet: a PNG, JPG or WebP up to 16 MB.'}</p>
      {preview && (
        <div className="space-y-1.5">
          <p className="text-[12px] text-muted" aria-live="polite">{placing === null ? 'Use “Pin” on a room, then tap its place on the plan.' : `Tap the plan to place “${rooms[placing]?.name || 'room'}”.`}</p>
          <div className={`relative mx-auto w-full max-w-xl ${placing === null ? '' : 'cursor-crosshair'}`} style={{ aspectRatio: `${preview.width} / ${preview.height}` }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- signed private-storage URL, already sized WebP */}
            <img src={preview.url} alt={`${floor.label} plan, for placing room pins`} className="size-full object-contain" draggable={false}
              onClick={(e) => { if (placing === null) return; const pin = pinFromPoint(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect()); if (pin) setRooms((rs) => rs.map((r, j) => (j === placing ? { ...r, pin } : r))); setPlacing(null) }} />
            {rooms.map((r, i) => r.pin && (
              <span key={i} aria-hidden className="pointer-events-none absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-brand bg-surface text-[11px] font-semibold tabular-nums text-brand shadow-md" style={{ left: `${r.pin.x * 100}%`, top: `${r.pin.y * 100}%` }}>{i + 1}</span>
            ))}
          </div>
        </div>
      )}
      <div className="space-y-1.5">
        {rooms.map((r, i) => (
          <div key={i} className="grid grid-cols-2 gap-1.5 sm:grid-cols-[1.4fr_1fr_6rem_1.6fr_auto_auto]">
            <input aria-label="Room name" className={field} placeholder="Room" maxLength={60} value={r.name} onChange={(e) => set(i, 'name', e.target.value)} />
            <input aria-label="Dimensions" className={field} placeholder={'12\'0" x 14\'0"'} maxLength={40} value={r.dimensions} onChange={(e) => set(i, 'dimensions', e.target.value)} />
            <input aria-label="Area in square feet" className={field} inputMode="decimal" placeholder="sq ft" value={r.area} onChange={(e) => set(i, 'area', e.target.value.replace(/[^0-9.]/g, ''))} />
            <input aria-label="Note" className={field} placeholder="Note (optional)" maxLength={200} value={r.note} onChange={(e) => set(i, 'note', e.target.value)} />
            {preview ? (
              <Button size="icon" variant={placing === i ? 'primary' : r.pin ? 'secondary' : 'ghost'} aria-pressed={placing === i} aria-label={r.pin ? `Move the pin for ${r.name || 'room'}` : `Place a pin for ${r.name || 'room'}`}
                onClick={() => setPlacing(placing === i ? null : i)}><MapPin aria-hidden /></Button>
            ) : <span aria-hidden />}
            <Button size="icon" variant="ghost" aria-label={`Remove ${r.name || 'room'}`} onClick={() => { setPlacing(null); setRooms((rs) => rs.filter((_, j) => j !== i)) }}><Trash2 aria-hidden /></Button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={rooms.length >= TYPOLOGY_LIMITS.roomsPerFloor} onClick={() => setRooms((rs) => [...rs, { name: '', dimensions: '', area: '', note: '', pin: null }])}><Plus aria-hidden /> Add room</Button>
          <Button size="sm" loading={busy === `rooms:${floor.id}`} disabled={busy !== null} onClick={() => void save()}>Save rooms</Button>
        </div>
      </div>
    </div>
  )
}
