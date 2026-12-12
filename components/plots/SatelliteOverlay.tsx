'use client'
// components/plots/SatelliteOverlay.tsx — the plot layout laid over satellite imagery (Esri World Imagery). The drawing is
// placed by the projective transform (CSS matrix3d) of FOUR pinned corners (lib/plots/satellite.ts), so a rotated, skewed or
// perspective site lines up with the ground. Plots keep their live status colour; tapping one calls onSelect, so the page's
// own plot panel (cost sheet, enquiry) opens exactly as on the masterplan. In edit mode the four corner pins drag (arrow
// keys nudge a focused pin). Leaflet is imported only here, and this file only loads when someone opens Satellite.
import { useEffect, useRef } from 'react'
import 'leaflet/dist/leaflet.css'
import type { LayoutShape } from '@/lib/plots/svg'
import { CORNER_KEYS, ESRI_ATTRIBUTION, ESRI_TILES, fromMetres, matrix3dFor, STATUS_COLORS, type CornerKey, type LatLng, type SatCorners } from '@/lib/plots/satellite'

const SVGNS = 'http://www.w3.org/2000/svg'
const FALLBACK = '#94A3B8'
const PIN_LABEL: Record<CornerKey, string> = { nw: 'NW', ne: 'NE', se: 'SE', sw: 'SW' }
const PIN_NAME: Record<CornerKey, string> = { nw: 'top-left', ne: 'top-right', se: 'bottom-right', sw: 'bottom-left' }

export interface SatelliteOverlayProps {
  viewBox: string
  shapes: LayoutShape[]
  plots: Record<string, { status: string; unitNumber?: string }>
  corners: SatCorners
  /** 0.1–1: how strongly the plots sit over the imagery. */
  opacity?: number
  /** Status → colour (CSS colour or var()). Unknown statuses are grey. */
  colors?: Record<string, string>
  /** Statuses switched off in the page's filter. */
  hiddenStatuses?: string[]
  selected?: string | null
  onSelect?: (plotKey: string) => void
  editable?: boolean
  onChange?: (c: SatCorners) => void
  /** Change this number to bring the whole layout back into view (after "go to" / reset). */
  fitSignal?: number
  height?: number | string
}

export function SatelliteOverlay({ viewBox, shapes, plots, corners, opacity = 0.85, colors, hiddenStatuses, selected = null, onSelect, editable = false, onChange, fitSignal = 0, height = 480 }: SatelliteOverlayProps) {
  const box = useRef<HTMLDivElement>(null)
  const live = useRef({ corners, opacity, plots, colors, hiddenStatuses, selected, onSelect, onChange })
  const api = useRef<{ sync: () => void; restyle: () => void; fit: () => void } | null>(null)

  useEffect(() => {
    let disposed = false
    let cleanup = () => {}
    void import('leaflet').then(({ default: L }) => {
      if (disposed || !box.current) return
      const map = L.map(box.current, { zoomAnimation: false, scrollWheelZoom: false, attributionControl: true, zoomControl: true })
      L.tileLayer(ESRI_TILES, { maxZoom: 20, maxNativeZoom: 18, attribution: ESRI_ATTRIBUTION }).addTo(map)
      const ll = (p: LatLng): [number, number] => [p.lat, p.lng]
      const c0 = live.current.corners
      map.fitBounds(L.latLngBounds(CORNER_KEYS.map((k) => ll(c0[k]))).pad(0.2))

      const [, , w, h] = viewBox.split(/[\s,]+/).map(Number)
      const svg = document.createElementNS(SVGNS, 'svg')
      svg.setAttribute('viewBox', viewBox); svg.setAttribute('width', String(w)); svg.setAttribute('height', String(h))
      Object.assign(svg.style, { position: 'absolute', left: '0', top: '0', transformOrigin: '0 0', overflow: 'visible', pointerEvents: 'none' })
      const els = new Map<string, SVGElement>()
      for (const s of shapes) {
        const el = document.createElementNS(SVGNS, s.kind) as SVGElement
        for (const [k, v] of Object.entries(s.attrs)) el.setAttribute(k, v)
        if (s.transform) el.setAttribute('transform', s.transform)
        el.setAttribute('vector-effect', 'non-scaling-stroke')
        if (s.key) {
          const key = s.key
          el.style.pointerEvents = editable ? 'none' : 'auto'; el.style.cursor = 'pointer'
          el.dataset.plot = key
          el.addEventListener('click', (ev) => { ev.stopPropagation(); live.current.onSelect?.(key) })
          els.set(key, el)
        } else { el.style.fill = 'none'; el.style.stroke = 'rgba(255,255,255,0.6)'; el.style.strokeWidth = '1' }
        svg.appendChild(el)
      }
      map.getPanes().overlayPane.appendChild(svg)

      const restyle = () => {
        const { plots: pl, colors: col, hiddenStatuses: hid, selected: sel } = live.current
        for (const [key, el] of els) {
          const st = pl[key]?.status
          const off = !!st && !!hid?.includes(st)
          el.style.fill = (st && (col ?? STATUS_COLORS)[st]) || FALLBACK
          el.style.fillOpacity = off ? '0.06' : '0.62'
          el.style.stroke = sel === key ? '#ffffff' : 'rgba(255,255,255,0.85)'
          el.style.strokeWidth = sel === key ? '3' : '1.2'
          el.style.pointerEvents = editable || off ? 'none' : 'auto'
        }
      }
      const place = () => {
        const k = live.current.corners
        const pts = CORNER_KEYS.map((key) => { const p = map.latLngToLayerPoint(ll(k[key])); return { x: p.x, y: p.y } }) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }]
        const m = matrix3dFor(viewBox, pts)
        svg.style.transform = m ?? 'none'
        svg.style.opacity = String(live.current.opacity)
      }
      map.on('zoomend moveend viewreset resize', place)

      // Edit mode: four draggable corner pins (44px touch targets), nudged by arrow keys (1 m; Shift 10 m).
      const markers = new Map<CornerKey, import('leaflet').Marker>()
      if (editable) {
        const icon = (key: CornerKey) => L.divIcon({ className: '', iconSize: [44, 44], iconAnchor: [22, 22],
          html: `<div style="width:44px;height:44px;display:grid;place-items:center"><div style="width:30px;height:30px;border-radius:9999px;background:#4F46E5;color:#fff;border:2px solid #fff;display:grid;place-items:center;font:700 11px/1 system-ui;box-shadow:0 1px 4px rgba(0,0,0,.45)">${PIN_LABEL[key]}</div></div>` })
        for (const key of CORNER_KEYS) {
          const mk = L.marker(ll(live.current.corners[key]), { draggable: true, keyboard: true, icon: icon(key), title: `Drag the ${PIN_NAME[key]} corner of the drawing. Arrow keys nudge it.`, alt: `${PIN_NAME[key]} corner` }).addTo(map)
          const move = (lat: number, lng: number, done: boolean) => {
            const next = { ...live.current.corners, [key]: { lat, lng } }
            live.current.corners = next; place()
            if (done) live.current.onChange?.(next)
          }
          mk.on('drag', () => { const p = mk.getLatLng(); move(p.lat, p.lng, false) })
          mk.on('dragend', () => { const p = mk.getLatLng(); move(p.lat, p.lng, true) })
          mk.getElement()?.addEventListener('keydown', (ev) => {
            const e = ev as KeyboardEvent
            const step = e.shiftKey ? 10 : 1
            const d: Record<string, [number, number]> = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] }
            const v = d[e.key]; if (!v) return
            e.preventDefault(); e.stopPropagation()
            const cur = mk.getLatLng()
            const np = fromMetres({ lat: cur.lat, lng: cur.lng }, v[0], v[1])
            mk.setLatLng([np.lat, np.lng]); move(np.lat, np.lng, true)
          })
          markers.set(key, mk)
        }
      }
      const fit = () => map.fitBounds(L.latLngBounds(CORNER_KEYS.map((k) => ll(live.current.corners[k]))).pad(0.2), { animate: false })
      api.current = {
        restyle, fit,
        sync: () => { for (const [key, mk] of markers) { const p = live.current.corners[key]; mk.setLatLng([p.lat, p.lng]) } place() },
      }
      restyle(); place()
      cleanup = () => { api.current = null; map.off(); map.remove(); svg.remove() }
    })
    return () => { disposed = true; cleanup() }
  // Re-create only when the drawing or mode changes; corner, opacity and status edits update in place below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewBox, shapes.length, editable])

  // Hand the latest props to the (long-lived) Leaflet handlers, then repaint in place.
  useEffect(() => { live.current = { corners, opacity, plots, colors, hiddenStatuses, selected, onSelect, onChange }; api.current?.sync(); api.current?.restyle() }, [corners, opacity, plots, colors, hiddenStatuses, selected, onSelect, onChange])

  useEffect(() => { if (fitSignal) api.current?.fit() }, [fitSignal])

  return <div ref={box} style={{ height }} className="w-full overflow-hidden rounded-xl border border-default bg-surface-sunken" aria-label="Plot layout on satellite imagery" role="region" />
}
