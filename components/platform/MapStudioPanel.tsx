'use client'
// components/platform/MapStudioPanel.tsx — Console Studio tools beside the editor (staff only; never in client chat).
//   Rio Assist: QA Check (overlaps, duplicates, unnumbered, out of bounds) and Auto-Link Inventory (how many plots the
//   plot numbers link — "12", "N12", "P-12", "111/A" — when the client approves; staff never see unit numbers).
//   Manual fallback, identical with Rio offline: 1-click bulk import of Blender projected JSON or named SVG outlines.
//   3D / 2D backdrop: PNG/JPG/WebP up to 15 MB, shown 1:1 behind the outlines (same framing as the page image).
import { useRef, useState } from 'react'
import { ImagePlus, Link2, Loader2, Map as MapIcon, ShieldCheck, Trash2, Upload } from 'lucide-react'
import { Alert, Badge, Button, Card, Field, Input, Select } from '@/components/ui'
import { toast } from '@/components/ui/toast'
import type { StudioQa } from '@/lib/plots/studio'

const MB = 1024 * 1024

export function MapStudioPanel({ orgId, versionId, editable, hasBackdrop, binding, rioOnline, page }: {
  orgId: string; versionId: string; editable: boolean; hasBackdrop: boolean; binding: { viewType: 'masterplan' | 'tower_floor_plan'; towerName: string | null; floorFrom: number | null; floorTo: number | null }; rioOnline: boolean; page: { width: number; height: number }
}) {
  const base = `/api/admin/plot-maps/versions/${versionId}/studio`
  const [busy, setBusy] = useState<'qa' | 'link' | 'import' | 'backdrop' | 'remove' | 'generate' | 'binding' | null>(null)
  const [viewType, setViewType] = useState(binding.viewType)
  const [tower, setTower] = useState(binding.towerName ?? '')
  const [from, setFrom] = useState(binding.floorFrom != null ? String(binding.floorFrom) : '')
  const [to, setTo] = useState(binding.floorTo != null ? String(binding.floorTo) : '')
  const [error, setError] = useState<string | null>(null)
  const [qa, setQa] = useState<StudioQa | null>(null)
  const [showLinks, setShowLinks] = useState(false)
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const importRef = useRef<HTMLInputElement>(null)
  const backdropRef = useRef<HTMLInputElement>(null)

  async function check(which: 'qa' | 'link') {
    setBusy(which); setError(null)
    try {
      const res = await fetch(`${base}?orgId=${orgId}`, { cache: 'no-store' })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not check the map.'); return }
      setQa(out.qa); setShowLinks(which === 'link')
    } catch { setError('Network error. Please try again.') } finally { setBusy(null) }
  }

  async function importFile(file: File) {
    setError(null)
    const isJson = /\.json$/i.test(file.name) || file.type === 'application/json'
    const isSvg = /\.svg$/i.test(file.name) || file.type === 'image/svg+xml'
    if (!isJson && !isSvg) { setError('Choose a Blender .json export or an .svg with named plots.'); return }
    if (file.size > (isJson ? 5 : 3) * MB) { setError(`The file is larger than ${isJson ? 5 : 3} MB.`); return }
    setBusy('import')
    try {
      const res = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, action: 'import', format: isJson ? 'blender_json' : 'svg', mode, text: await file.text() }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'The import failed.'); return }
      toast.success(`Imported ${out.imported} plots`, { description: `${out.added} new · ${out.updated} updated${out.removed ? ` · ${out.removed} removed` : ''}${out.skipped?.length ? ` · ${out.skipped.length} skipped` : ''}. Reloading the editor…` })
      setQa(out.qa); setShowLinks(false)
      setTimeout(() => window.location.reload(), 900) // the editor re-reads the saved outlines
    } catch { setError('Network error. Please try again.') } finally { setBusy(null); if (importRef.current) importRef.current.value = '' }
  }

  async function uploadBackdrop(file: File) {
    setError(null)
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { setError('Use a PNG, JPG or WebP image.'); return }
    if (file.size > 15 * MB) { setError('The backdrop is larger than 15 MB.'); return }
    setBusy('backdrop')
    try {
      const form = new FormData(); form.set('orgId', orgId); form.set('file', file)
      const res = await fetch(base, { method: 'PUT', body: form })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'The backdrop could not be saved.'); return }
      toast.success('Backdrop added', { description: 'Shown 1:1 behind the outlines. Reloading…' })
      setTimeout(() => window.location.reload(), 900)
    } catch { setError('Network error. Please try again.') } finally { setBusy(null); if (backdropRef.current) backdropRef.current.value = '' }
  }

  async function generateBackdrop() {
    setBusy('generate'); setError(null)
    try {
      const res = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, action: 'generate_backdrop' }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'The clean masterplan could not be made.'); return }
      window.location.reload()
    } catch { setError('Network error. Please try again.') } finally { setBusy(null) }
  }

  async function removeBackdrop() {
    setBusy('remove'); setError(null)
    try {
      const res = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, action: 'remove_backdrop' }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not remove the backdrop.'); return }
      window.location.reload()
    } catch { setError('Network error. Please try again.') } finally { setBusy(null) }
  }

  async function saveBinding() {
    setBusy('binding'); setError(null)
    const plan = viewType === 'tower_floor_plan'
    try {
      const res = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, action: 'floor_binding', viewType, towerName: plan ? tower.trim() : null, floorFrom: plan && from !== '' ? Number(from) : null, floorTo: plan && to !== '' ? Number(to) : null }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) { setError(out.error ?? 'Could not save the tower and floors.'); return }
      toast.success(plan ? `Floor plan bound to ${tower.trim()}, floors ${from}–${to}` : 'Set as a masterplan')
    } catch { setError('Network error. Please try again.') } finally { setBusy(null) }
  }

  const spin = (b: typeof busy) => (busy === b ? <Loader2 className="animate-spin" aria-hidden /> : null)
  const issues = qa ? qa.overlaps.length + qa.duplicates.length + qa.outOfBounds.length + qa.crossing.length + qa.tooSmall.length : 0
  return (
    <Card className="space-y-4 p-4" aria-label="Studio tools">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[14px] font-semibold">Studio</h2>
        <Badge tone={rioOnline ? 'success' : 'neutral'}>{rioOnline ? 'Rio online' : 'Rio offline · manual mode'}</Badge>
      </div>
      {!rioOnline && (
        <Alert tone="info" title="Rio is offline">
          Every tool below runs on our server without it: QA, auto-link counts, bulk import, the editor and publishing.
        </Alert>
      )}
      {error && <Alert tone="danger">{error}</Alert>}

      <section className="space-y-2" aria-labelledby="studio-rio">
        <h3 id="studio-rio" className="text-[13px] font-semibold">Rio Assist</h3>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => check('qa')} disabled={!!busy}>{spin('qa') ?? <ShieldCheck aria-hidden />} Rio QA Check</Button>
          <Button size="sm" variant="secondary" onClick={() => check('link')} disabled={!!busy}>{spin('link') ?? <Link2 aria-hidden />} Rio Auto-Link Inventory</Button>
        </div>
        {qa && (
          <div className="space-y-1 rounded-lg border border-default p-3 text-[13px]" role="status">
            <p className="font-medium">{qa.total} plots · {issues === 0 ? <span className="text-success">no blocking issues</span> : <span className="text-danger">{issues} to fix</span>}</p>
            {qa.overlaps.length > 0 && <p className="text-danger">Overlapping: {qa.overlaps.slice(0, 20).map(([a, b]) => `${a} / ${b}`).join(', ')}</p>}
            {qa.duplicates.length > 0 && <p className="text-danger">Number used twice: {qa.duplicates.join(', ')}</p>}
            {qa.outOfBounds.length > 0 && <p className="text-danger">Outside the page: {qa.outOfBounds.join(', ')}</p>}
            {qa.crossing.length > 0 && <p className="text-danger">Outline crosses itself: {qa.crossing.join(', ')}</p>}
            {qa.tooSmall.length > 0 && <p className="text-warning">Very small: {qa.tooSmall.join(', ')}</p>}
            {qa.unnumbered.length > 0 && <p className="text-warning">Missing a plot number: {qa.unnumbered.join(', ')}</p>}
            {showLinks && qa.links && (
              <p className="text-muted">
                <span className="font-medium text-foreground">{qa.links.linked}</span> linked · <span className="font-medium text-foreground">{qa.links.matchable}</span> more link by plot number when the client approves ·{' '}
                <span className="font-medium text-foreground">{qa.links.unmatched}</span> have no unit with that number (the client links them, or adds the units).
              </p>
            )}
          </div>
        )}
      </section>

      <section className="space-y-2" aria-labelledby="studio-import">
        <h3 id="studio-import" className="text-[13px] font-semibold">Bulk import (manual fallback)</h3>
        <p className="text-[12px] text-muted">Blender projected JSON <code className="text-[11px]">{'{ plots: [{ plot_number, area_sqyd, polygon_2d_norm: [[x,y],…] }] }'}</code> (0–1, top-left origin), or an SVG whose plot shapes are named with their numbers and framed like the page.</p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Existing plots" className="min-w-44">
            <Select value={mode} onChange={(e) => setMode(e.target.value as 'merge' | 'replace')} disabled={!editable}>
              <option value="merge">Keep; replace matching numbers</option>
              <option value="replace">Replace all with the import</option>
            </Select>
          </Field>
          <input ref={importRef} type="file" accept=".json,.svg,application/json,image/svg+xml" className="sr-only" id={`import-${versionId}`} onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} disabled={!editable || !!busy} />
          <Button size="sm" onClick={() => importRef.current?.click()} disabled={!editable || !!busy}>{spin('import') ?? <Upload aria-hidden />} Import outlines</Button>
        </div>
        {!editable && <p className="text-[12px] text-muted">Only a draft can be changed. For a live map, create a fix draft from its ticket.</p>}
      </section>

      <section className="space-y-2" aria-labelledby="studio-floors">
        <h3 id="studio-floors" className="text-[13px] font-semibold">Tower floor plan (map once, apply to a floor range)</h3>
        <p className="text-[12px] text-muted">For an apartment tower: upload one typical floor plan, number each flat by its stack (<code className="text-[11px]">01</code>, <code className="text-[11px]">02</code>…), then bind it to the floors it repeats on. Buyers pick any floor in the range and see that floor’s live availability on these outlines.</p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="This map is" className="min-w-44">
            <Select value={viewType} onChange={(e) => setViewType(e.target.value as typeof viewType)} disabled={!editable}>
              <option value="masterplan">A masterplan (plots)</option>
              <option value="tower_floor_plan">A tower’s typical floor plan</option>
            </Select>
          </Field>
          {viewType === 'tower_floor_plan' && (<>
            <Field label="Tower" className="w-32"><Input  value={tower} maxLength={60} placeholder="Tower A" onChange={(e) => setTower(e.target.value)} disabled={!editable} /></Field>
            <Field label="Floors from" className="w-24"><Input type="number" inputMode="numeric"  value={from} onChange={(e) => setFrom(e.target.value)} disabled={!editable} /></Field>
            <Field label="to" className="w-24"><Input type="number" inputMode="numeric"  value={to} onChange={(e) => setTo(e.target.value)} disabled={!editable} /></Field>
          </>)}
          <Button size="sm" onClick={saveBinding} disabled={!editable || !!busy}>{spin('binding')} Save</Button>
        </div>
      </section>

      <section className="space-y-2" aria-labelledby="studio-backdrop">
        <h3 id="studio-backdrop" className="text-[13px] font-semibold">Base layer</h3>
        <p className="text-[12px] text-muted">Buyers see the base layer behind the plot colours: the original drawing, a clean masterplan drawn from these outlines (roads, road widths, north arrow and a scale bar when the scale is set), or your own render. Upload: PNG, JPG or WebP up to 15 MB, rendered from the same top view as the page ({page.width} × {page.height} px shape, within 2%).</p>
        <div className="flex flex-wrap gap-2">
          <input ref={backdropRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => e.target.files?.[0] && uploadBackdrop(e.target.files[0])} disabled={!editable || !!busy} />
          <Button size="sm" onClick={generateBackdrop} disabled={!editable || !!busy}>{spin('generate') ?? <MapIcon aria-hidden />} {hasBackdrop ? 'Redraw clean masterplan' : 'Make clean masterplan'}</Button>
          <Button size="sm" variant="secondary" onClick={() => backdropRef.current?.click()} disabled={!editable || !!busy}>{spin('backdrop') ?? <ImagePlus aria-hidden />} {hasBackdrop ? 'Replace backdrop' : 'Upload backdrop'}</Button>
          {hasBackdrop && <Button size="sm" variant="ghost" onClick={removeBackdrop} disabled={!editable || !!busy}>{spin('remove') ?? <Trash2 aria-hidden />} Use the original drawing</Button>}
        </div>
      </section>
    </Card>
  )
}
