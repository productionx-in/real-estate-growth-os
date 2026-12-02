'use client'
// components/plots/MapViewBeacon.tsx — tells RE once per page load that a buyer opened their personal map link.
import { useEffect } from 'react'

export function MapViewBeacon({ token, v }: { token: string; v: string }) {
  useEffect(() => {
    void fetch(`/api/public/plot-maps/${token}/view`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v }), keepalive: true }).catch(() => {})
  }, [token, v])
  return null
}
