'use client'
// components/plots/SatelliteOverlay.tsx — the plot layout laid over satellite imagery (Esri World Imagery). The drawing
// is placed by the affine fit of three pinned corners (lib/plots/geo.ts), so it follows the real site's rotation and
// shape. Plots are coloured by live status; tapping one shows its number and status. In edit mode the three corner
// pins can be dragged to line the drawing up with the ground. Leaflet loads only in the browser.
import { useEffect, useRef } from 'react'
import 'leaflet/dist/leaflet.css'
import type { LayoutShape } from '@/lib/plots/svg'
import { affineFor, type GeoCorners, type LatLng } from '@/lib/plots/geo'

const COLOR: Record<string, string> = { available: '#10B981', reserved: '#F59E0B', on_hold: '#F59E0B', booked: '#E11D48', sold: '#E11D48', blocked: '#94A3B8' }
const LABEL: Record<string, string> = { available: 'Available', reserved: 'Reserved', on_hold: 'On hold', booked: 'Booked', sold: 'Sold', blocked: 'Blocked' }
const SVGNS = 'http://www.w3.org/2000/svg'

export function SatelliteOverlay({ viewBox, shapes, plots, corners, editable = false, onChange, height = 420 }: {
  viewBox: string; shapes: LayoutShape[]; plots: Record<string, { status: string; unitNumber?: string }>
  corners: GeoCorners; editable?: boolean; onChange?: (c: GeoCorners) => void; height?: number
}) {
  const box = useRef<HTMLDivElement>(null)
  const cornersRef = useRef(corners)
  cornersRef.current = corners

  useEffect(() => {
    let disposed = false
    let cleanup = () => {}
    void import('leaflet').then(({ default: L }) => {
      if (disposed || !box.current) return
      const map = L.map(box.current, { zoomAnimation: false, scrollWheelZoom: false, attributionControl: true })
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Imagery © Esri' }).addTo(map)
      const c = cornersRef.current
      const br: LatLng = [c.tr[0] + c.bl[0] - c.tl[0], c.tr[1] + c.bl[1] - c.tl[1]]
      map.fitBounds(L.latLngBounds([c.tl, c.tr, c.bl, br]).pad(0.15))

      // The drawing as an SVG placed in the overlay pane by a CSS affine matrix.
      const [, , w, h] = viewBox.split(/[\s,]+/).map(Number)
      const svg = document.createElementNS(SVGNS, 'svg')
      svg.setAttribute('viewBox', viewBox); svg.setAttribute('width', String(w)); svg.setAttribute('height', String(h))
      Object.assign(svg.style, { position: 'absolute', left: '0', top: '0', transformOrigin: '0 0', overflow: 'visible', pointerEvents: 'none' })
      for (const s of shapes) {
        const el = document.createElementNS(SVGNS, s.kind)
        for (const [k, v] of Object.entries(s.attrs)) el.setAttribute(k, v)
        if (s.transform) el.setAttribute('transform', s.transform)
        const st = s.key ? plots[s.key]?.status : undefined
        if (s.key) {
          el.setAttribute('fill', COLOR[st ?? ''] ?? '#CBD5E1'); el.setAttribute('fill-opacity', '0.55')
          el.setAttribute('stroke', '#ffffff'); el.setAttribute('stroke-width', '1.5'); el.setAttribute('vector-effect', 'non-scaling-stroke')
          ;(el as SVGElement).style.pointerEvents = 'auto'; (el as SVGElement).style.cursor = 'pointer'
          el.addEventListener('click', (ev) => {
            const ll = map.mouseEventToLatLng(ev as MouseEvent)
            L.popup().setLatLng(ll).setContent(`<strong>${s.key}</strong><br/>${LABEL[st ?? ''] ?? 'Plot'}`).openOn(map)
          })
        } else {
          el.setAttribute('fill', 'none'); el.setAttribute('stroke', 'rgba(255,255,255,0.6)'); el.setAttribute('stroke-width', '1'); el.setAttribute('vector-effect', 'non-scaling-stroke')
        }
        svg.appendChild(el)
      }
      map.getPanes().overlayPane.appendChild(svg)
      const place = () => {
        const k = cornersRef.current
        const pt = (p: LatLng) => map.latLngToLayerPoint(p)
        const m = affineFor(viewBox, { tl: pt(k.tl), tr: pt(k.tr), bl: pt(k.bl) })
        svg.style.transform = `matrix(${m.a}, ${m.b}, ${m.c}, ${m.d}, ${m.e}, ${m.f})`
      }
      map.on('zoomend moveend viewreset resize', place)
      place()

      // Edit mode: three draggable corner pins.
      const markers: L.Marker[] = []
      if (editable) {
        const pin = (label: string) => L.divIcon({ className: '', iconSize: [28, 28], iconAnchor: [14, 14], html: `<div style="width:28px;height:28px;border-radius:9999px;background:#4338CA;color:#fff;border:2px solid #fff;display:grid;place-items:center;font:600 11px system-ui;box-shadow:0 2px 6px rgba(0,0,0,.4)">${label}</div>` })
        for (const [key, label] of [['tl', 'TL'], ['tr', 'TR'], ['bl', 'BL']] as const) {
          const mk = L.marker(cornersRef.current[key], { draggable: true, icon: pin(label), title: `Drag the ${label === 'TL' ? 'top-left' : label === 'TR' ? 'top-right' : 'bottom-left'} corner of the drawing` }).addTo(map)
          mk.on('drag', () => { const p = mk.getLatLng(); cornersRef.current = { ...cornersRef.current, [key]: [p.lat, p.lng] }; place() })
          mk.on('dragend', () => onChange?.(cornersRef.current))
          markers.push(mk)
        }
      }
      cleanup = () => { map.off(); map.remove(); svg.remove() }
    })
    return () => { disposed = true; cleanup() }
  // Re-create only when the drawing or mode changes; corner edits move the pins/overlay in place.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewBox, shapes, plots, editable])

  return <div ref={box} style={{ height }} className="w-full overflow-hidden rounded-xl border border-default bg-surface-sunken" aria-label="Plot layout on satellite imagery" role="region" />
}
