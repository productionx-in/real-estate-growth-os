'use client'
// components/plots/TowerView.tsx — apartment towers on the project map page (PR 2c). Zero blueprint needed: built from
// inventory (tower, floor, unit number). Three views of one tower:
//   3D Stack   — each floor a frosted plate in pure CSS 3D (perspective + rotateX(55deg) rotateZ(-35deg); no WebGL).
//                Floor pills bottom-left focus a plate; the status legend sits bottom-right; tapping a flat lifts it
//                (translateZ(10px)) and opens the unit sheet with the live cost sheet and Hold / Book / Quote.
//   2D Grid    — floors top to bottom (highest first), flats left to right; the floor column is sticky and the grid
//                scrolls sideways on a phone.
//   Floor Plan — the tower's typical floor plan (mapped once, bound to a floor range) with the selected floor's live
//                statuses overlaid by stack position.
// Motion is off under prefers-reduced-motion; taps use onClick (the pointer never drags here, so no tap/drag conflict).
import { useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { Layers3, LayoutGrid, Map as MapIcon } from 'lucide-react'
import { Badge, Skeleton } from '@/components/ui'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { PlotMap, OVERLAY_ALPHA } from '@/components/plots/PlotMap'
import { useStatusLabels } from '@/components/settings/WorkspacePrefs'
import { cn } from '@/lib/utils/cn'
import { inr, type Charge } from '@/lib/calculators/finance'
import { inFloorRange, liveCost, normStack, towerStacks, unitAt, type PlacedUnit, type QuoteSettings, type TowerModel } from '@/lib/plots/towers'
import type { FloorPlanLayer } from '@/lib/dal/tower-view'
import type { PlotInfo } from '@/lib/dal/plot-layouts'

const PlotUnitActions = dynamic(() => import('@/components/plots/PlotUnitActions').then((m) => m.PlotUnitActions), { ssr: false })

const STATUS_COLOR: Record<string, string> = {
  available: 'var(--success)', on_hold: 'var(--warning)', reserved: 'var(--warning)', booked: 'var(--info)', sold: 'var(--danger)', blocked: 'var(--foreground-subtle)',
}
const tint = (status: string, extra = 0.14) => `color-mix(in srgb, ${STATUS_COLOR[status] ?? 'var(--foreground-subtle)'} ${Math.round(((OVERLAY_ALPHA[status] ?? 0.42) + extra) * 100)}%, transparent)`
const DEFAULT_LABEL: Record<string, string> = { available: 'Open', on_hold: 'Hold', reserved: 'Hold', booked: 'Booked', sold: 'Sold', blocked: 'Blocked' }
const LEGEND_ORDER = ['available', 'on_hold', 'booked', 'sold', 'blocked']

type Mode = '3d' | '2d' | 'plan'
const TILE = 52, GAP = 6

export interface TowerViewProps { towers: TowerModel[]; floorPlans: FloorPlanLayer[]; canAct: boolean; showPrices: boolean; unitHref: string }

export function TowerView({ towers, floorPlans, canAct, showPrices, unitHref }: TowerViewProps) {
  const labels = useStatusLabels()
  const label = (st: string) => labels[st as keyof typeof labels] ?? DEFAULT_LABEL[st] ?? st
  const [towerKey, setTowerKey] = useState(towers[0]?.key ?? '')
  const tower = towers.find((t) => t.key === towerKey) ?? towers[0]
  const [mode, setMode] = useState<Mode>('3d')
  const [floor, setFloor] = useState<number | null>(null)
  const [openUnit, setOpenUnit] = useState<PlacedUnit | null>(null)
  const activeFloor = tower ? (floor != null && tower.floors.some((f) => f.floor === floor) ? floor : tower.floors[0]?.floor ?? null) : null
  const stacks = useMemo(() => (tower ? towerStacks(tower) : []), [tower])
  const plan = useMemo(() => {
    if (!tower || activeFloor == null) return null
    return floorPlans.find((p) => normStack(p.tower) === normStack(tower.key) || p.tower.trim().toLowerCase() === tower.label.trim().toLowerCase()
      ? inFloorRange(activeFloor, p.floorFrom, p.floorTo) : false) ?? null
  }, [floorPlans, tower, activeFloor])
  const hasPlan = !!tower && floorPlans.some((p) => normStack(p.tower) === normStack(tower.key) || p.tower.trim().toLowerCase() === tower.label.trim().toLowerCase())
  if (!tower || activeFloor == null) return null

  const counts: Record<string, number> = {}
  for (const f of tower.floors) for (const u of f.units) counts[u.status] = (counts[u.status] ?? 0) + 1
  const legend = LEGEND_ORDER.filter((s) => counts[s])
  const modes: { id: Mode; text: string; icon: typeof Layers3 }[] = [
    { id: '3d', text: '3D Stack', icon: Layers3 }, { id: '2d', text: '2D Grid', icon: LayoutGrid }, ...(hasPlan ? [{ id: 'plan' as const, text: 'Floor Plan', icon: MapIcon }] : []),
  ]
  const currentMode: Mode = mode === 'plan' && !hasPlan ? '3d' : mode

  return (
    <section aria-label="Apartment towers" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {towers.length > 1 ? (
          <div role="tablist" aria-label="Tower" className="flex flex-wrap gap-1.5">
            {towers.map((t) => (
              <button key={t.key} role="tab" aria-selected={t.key === tower.key} onClick={() => { setTowerKey(t.key); setFloor(null) }}
                className={cn('inline-flex min-h-10 items-center rounded-full border px-3.5 text-[13px] touch-manipulation', t.key === tower.key ? 'border-brand bg-brand-light font-medium text-brand' : 'border-default text-foreground hover:bg-surface-hover')}>
                {t.label}
              </button>
            ))}
          </div>
        ) : <h2 className="text-[14px] font-semibold">{tower.label}</h2>}
        <div role="tablist" aria-label="View" className="inline-flex rounded-full border border-default bg-surface p-0.5">
          {modes.map((m) => (
            <button key={m.id} role="tab" aria-selected={currentMode === m.id} onClick={() => setMode(m.id)}
              className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[13px] touch-manipulation', currentMode === m.id ? 'bg-brand text-brand-foreground' : 'text-muted hover:text-foreground')}>
              <m.icon aria-hidden className="size-3.5" /> {m.text}
            </button>
          ))}
        </div>
      </div>

      {currentMode === '3d' && <Stack3D tower={tower} stacks={stacks} floor={activeFloor} setFloor={setFloor} onOpen={setOpenUnit} openId={openUnit?.id ?? null} />}
      {currentMode === '2d' && <Grid2D tower={tower} stacks={stacks} floor={activeFloor} setFloor={setFloor} onOpen={setOpenUnit} openId={openUnit?.id ?? null} />}
      {currentMode === 'plan' && <FloorPlanMode tower={tower} plan={plan} floor={activeFloor} canAct={canAct} showPrices={showPrices} unitHref={unitHref} />}

      <FloorPills tower={tower} floor={activeFloor} setFloor={setFloor} legend={legend} counts={counts} label={label} />

      <Sheet open={!!openUnit} onOpenChange={(o) => { if (!o) setOpenUnit(null) }}>
        {openUnit && (
          <SheetContent title={`Unit ${openUnit.unitNumber}`} description={`${tower.label} · ${openUnit.floor === 0 ? 'Ground floor' : `Floor ${openUnit.floor}`}`} className="max-sm:max-h-[100dvh]">
            <UnitSheetBody key={openUnit.id} unit={openUnit} canAct={canAct} showPrices={showPrices} label={label} />
          </SheetContent>
        )}
      </Sheet>
    </section>
  )
}

// ── Floor pills (bottom-left) + status legend (bottom-right) ───────────────────────────────────────────────────

function FloorPills({ tower, floor, setFloor, legend, counts, label }: { tower: TowerModel; floor: number; setFloor: (f: number) => void; legend: string[]; counts: Record<string, number>; label: (s: string) => string }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 sm:max-w-[65%]">
        <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-subtle">Floor</p>
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Floors">
          {tower.floors.map((f) => (
            <button key={f.floor} aria-pressed={f.floor === floor} onClick={() => setFloor(f.floor)}
              className={cn('inline-flex min-h-10 shrink-0 items-center rounded-full border px-3 text-[13px] tabular-nums touch-manipulation', f.floor === floor ? 'border-brand bg-brand text-brand-foreground' : 'border-default bg-surface text-foreground hover:bg-surface-hover')}>
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted sm:justify-end" aria-label="Status legend">
        {legend.map((s) => (
          <li key={s} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-3 rounded-[4px] border border-default" style={{ background: tint(s, 0.1) }} />{label(s)} <span className="tabular-nums text-subtle">{counts[s]}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ── 3D stack ────────────────────────────────────────────────────────────────────────────────────────────────────

function Stack3D({ tower, stacks, floor, setFloor, onOpen, openId }: { tower: TowerModel; stacks: string[]; floor: number; setFloor: (f: number) => void; onOpen: (u: PlacedUnit) => void; openId: string | null }) {
  const cols = Math.max(2, Math.min(stacks.length || 4, 8))
  const rows = Math.max(1, Math.ceil((stacks.length || 4) / cols))
  const w = cols * (TILE + GAP) + GAP, d = rows * (TILE + GAP) + GAP
  const wrap = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  // Fit the rotated plate into the available width (390px phones included): its diagonal footprint after rotateZ(-35deg).
  const foot = w * Math.cos((35 * Math.PI) / 180) + d * Math.sin((35 * Math.PI) / 180)
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const fit = () => setScale(Math.min(1.3, Math.max(0.4, (el.clientWidth - 16) / foot)))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [foot])
  const floors = [...tower.floors].reverse() // lowest first: it sits at the bottom of the stack
  const idx = floors.findIndex((f) => f.floor === floor)
  const step = Math.max(14, Math.min(46, Math.round(520 / Math.max(floors.length, 1))))
  const height = Math.round((floors.length * step * 0.82 + d * 0.62 * 1 + 120) * scale)
  return (
    <div ref={wrap} className="surface-raised relative overflow-hidden rounded-2xl border border-default bg-surface-muted" style={{ height: Math.max(320, height) }}>
      <div className="absolute inset-0 grid place-items-center [perspective:1600px]" aria-hidden={false}>
        <div className="relative [transform-style:preserve-3d]"
          style={{ width: w, height: d, transform: `scale(${scale}) rotateX(55deg) rotateZ(-35deg) translateZ(${-(floors.length * step) / 2}px)` }}>
          {floors.map((f, i) => {
            const selected = f.floor === floor
            const above = i > idx
            return (
              <div key={f.floor} role="group" aria-label={`${tower.label} ${f.label}`}
                onClick={() => { if (!selected) setFloor(f.floor) }}
                className={cn('absolute inset-0 rounded-xl border bg-surface [transform-style:preserve-3d] motion-safe:transition-[opacity,box-shadow] motion-safe:duration-200',
                  selected ? 'border-brand [box-shadow:var(--shadow-xl)]' : 'border-default [box-shadow:var(--shadow-sm)] cursor-pointer',
                  above ? 'pointer-events-none opacity-[0.1]' : selected ? 'opacity-100' : 'opacity-60')}
                style={{ transform: `translateZ(${i * step}px)` }}>
                <span aria-hidden className="pointer-events-none absolute -left-1 top-1 -translate-x-full whitespace-nowrap text-[11px] font-medium text-subtle [transform:rotateZ(35deg)_rotateX(-55deg)] [transform-origin:right_top]">{f.label}</span>
                <div className="pointer-events-none absolute inset-0 grid p-[6px] [transform-style:preserve-3d]" style={{ gridTemplateColumns: `repeat(${cols}, ${TILE}px)`, gridAutoRows: `${TILE}px`, gap: GAP }}>
                  {f.units.map((u) => (
                    <button key={u.id} type="button" disabled={!selected} tabIndex={selected ? 0 : -1}
                      aria-label={`Unit ${u.unitNumber}, ${u.status.replace('_', ' ')}`}
                      onClick={(e) => { e.stopPropagation(); onOpen(u) }}
                      className={cn('pointer-events-auto grid place-items-center rounded-lg border text-[12px] font-semibold tabular-nums text-foreground touch-manipulation [transform-style:preserve-3d] [transform:translateZ(1px)]',
                        'motion-safe:transition-transform motion-safe:duration-150 hover:[transform:translateZ(10px)] focus-visible:[transform:translateZ(10px)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]',
                        u.id === openId ? 'border-brand [transform:translateZ(10px)]' : 'border-default')}
                      style={{ background: tint(u.status) }}>
                      {u.unitNumber}
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      <p className="pointer-events-none absolute left-3 top-2 text-[11px] text-subtle">{tower.label} · {tower.floors.length} floors · {tower.units} flats</p>
    </div>
  )
}

// ── 2D grid ──────────────────────────────────────────────────────────────────────────────────────────────────────

function Grid2D({ tower, stacks, floor, setFloor, onOpen, openId }: { tower: TowerModel; stacks: string[]; floor: number; setFloor: (f: number) => void; onOpen: (u: PlacedUnit) => void; openId: string | null }) {
  const cols = stacks.length ? stacks : ['']
  return (
    <div className="surface-raised overflow-x-auto rounded-2xl border border-default bg-surface" role="region" aria-label={`${tower.label} floor matrix`} tabIndex={0}>
      <table className="data-table w-max min-w-full">
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 w-24 border-b border-r border-default bg-surface px-3 py-2 text-left text-[11px] font-medium uppercase tracking-wide text-subtle">Floor</th>
            {cols.map((c) => <th key={c} scope="col" className="border-b border-default px-2 py-2 text-center text-[11px] font-medium uppercase tracking-wide text-subtle">{c ? `Flat ${String(c).padStart(2, '0')}` : 'Flats'}</th>)}
          </tr>
        </thead>
        <tbody>
          {tower.floors.map((f) => (
            <tr key={f.floor} className={f.floor === floor ? 'bg-brand-light' : undefined}>
              <th scope="row" className="sticky left-0 z-10 border-b border-r border-default bg-surface p-0 text-left font-medium">
                <button onClick={() => setFloor(f.floor)} className={cn('min-h-11 w-24 px-3 text-left touch-manipulation', f.floor === floor ? 'text-brand' : 'text-foreground')}>{f.label}</button>
              </th>
              {cols.map((c) => {
                const u = c ? f.units.find((x) => x.stack === c) : f.units[0]
                return (
                  <td key={c} className="border-b border-default p-1 text-center">
                    {u ? (
                      <button onClick={() => { setFloor(f.floor); onOpen(u) }} aria-label={`Unit ${u.unitNumber}, ${u.status.replace('_', ' ')}`}
                        className={cn('min-h-11 w-full min-w-16 rounded-lg border px-2 font-semibold tabular-nums text-foreground touch-manipulation motion-safe:transition-transform hover:[transform:translateY(-1px)]', u.id === openId ? 'border-brand' : 'border-default')}
                        style={{ background: tint(u.status) }}>{u.unitNumber}</button>
                    ) : <span aria-hidden className="text-subtle">·</span>}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── Floor plan range overlay ───────────────────────────────────────────────────────────────────────────────────

function FloorPlanMode({ tower, plan, floor, canAct, showPrices, unitHref }: { tower: TowerModel; plan: FloorPlanLayer | null; floor: number; canAct: boolean; showPrices: boolean; unitHref: string }) {
  const plots = useMemo(() => {
    const out: Record<string, PlotInfo> = {}
    if (!plan) return out
    for (const s of plan.shapes) {
      if (!s.key) continue
      const u = unitAt(tower, floor, s.key)
      if (!u) continue
      out[s.key] = { unitId: u.id, unitNumber: u.unitNumber, status: u.status, category: u.category, area: u.area, areaUnit: u.areaUnit, dimensions: null, facing: u.facing, corner: u.corner, roadWidthFt: null, price: u.price, rate: u.rate }
    }
    return out
  }, [plan, tower, floor])
  if (!plan) return <p className="rounded-xl border border-dashed border-default p-6 text-center text-[13px] text-muted">No floor plan covers this floor. Pick a floor inside the mapped range, or use the 3D or 2D view.</p>
  return (
    <div className="space-y-2">
      <p className="text-[12px] text-muted"><Badge tone="info">Typical floor plan</Badge> for floors {plan.floorFrom}–{plan.floorTo}; showing the live status of each flat on floor {floor}.</p>
      <PlotMap key={`${plan.versionId}-${floor}`} mode="team" viewBox={plan.viewBox} geometry={{ shapes: plan.shapes, labels: plan.labels }} plots={plots} showPrices={showPrices} unitHref={unitHref} actions={canAct} image={plan.image} />
    </div>
  )
}

// ── Unit sheet: details, live cost sheet, actions ────────────────────────────────────────────────────────────

interface Quote { unit: { area: number; areaUnit: string; rate: number }; premiums: Charge[]; settings: QuoteSettings }

function UnitSheetBody({ unit, canAct, showPrices, label }: { unit: PlacedUnit; canAct: boolean; showPrices: boolean; label: (s: string) => string }) {
  const [quote, setQuote] = useState<Quote | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>(showPrices ? 'loading' : 'ready')
  useEffect(() => {
    if (!showPrices) return
    let live = true
    fetch(`/api/inventory/${unit.id}/quote?floor=${unit.floor}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((q: Quote) => { if (live) { setQuote(q); setState('ready') } }).catch(() => { if (live) setState('error') })
    return () => { live = false }
  }, [unit.id, unit.floor, showPrices])
  const cost = quote && quote.unit.area > 0 && quote.unit.rate > 0 ? liveCost({ area: quote.unit.area, rate: quote.unit.rate }, quote.premiums, quote.settings) : null
  const row = (k: string, v: string, strong = false) => (
    <div className={cn('flex items-baseline justify-between gap-3 py-1.5 text-[13px]', strong && 'border-t border-default pt-2 text-[14px] font-semibold')}><dt className={strong ? '' : 'text-muted'}>{k}</dt><dd className="tabular-nums">{v}</dd></div>
  )
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={unit.status === 'available' ? 'success' : unit.status === 'on_hold' ? 'warning' : unit.status === 'booked' ? 'info' : 'neutral'}>{label(unit.status)}</Badge>
        {unit.bhk && <Badge tone="neutral">{unit.bhk}</Badge>}
        {unit.facing && <Badge tone="neutral">{unit.facing}-facing</Badge>}
        {unit.corner && <Badge tone="neutral">Corner</Badge>}
      </div>
      {unit.area != null && <p className="text-[13px] text-muted">{unit.area} {unit.areaUnit ?? ''} · {unit.floor === 0 ? 'Ground floor' : `Floor ${unit.floor}`}</p>}
      {showPrices && (
        <section aria-label="Live cost sheet" className="rounded-xl border border-default p-3">
          <h3 className="mb-1 text-[13px] font-semibold">Live cost sheet</h3>
          {state === 'loading' && <Skeleton className="h-28 w-full" />}
          {state === 'error' && <p role="alert" className="text-[13px] text-danger">Could not load the cost sheet. Try again.</p>}
          {state === 'ready' && !cost && <p className="text-[13px] text-muted">No area or rate is set for this unit yet.</p>}
          {cost && (
            <dl>
              {row('Base price', inr(cost.base))}
              {cost.floorRise > 0 && row('Floor rise', inr(cost.floorRise))}
              {cost.plc > 0 && row('PLC', inr(cost.plc))}
              {cost.other > 0 && row('Other charges', inr(cost.other))}
              {row('GST', inr(cost.gst))}
              {cost.sheet.stampDuty + cost.sheet.registration > 0 && row('Stamp duty & registration', inr(cost.sheet.stampDuty + cost.sheet.registration))}
              {row('Total', inr(cost.total), true)}
            </dl>
          )}
        </section>
      )}
      {canAct && <PlotUnitActions unitId={unit.id} />}
    </div>
  )
}
