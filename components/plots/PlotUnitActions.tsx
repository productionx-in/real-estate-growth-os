'use client'
// components/plots/PlotUnitActions.tsx — act on a plot straight from the team plot map: change its status (Hold, Book
// — booking captures the buyer and token, so Sales and Home stay in sync — Release…) or share a quote, without leaving
// the map. Loads the unit on demand; the server checks every action (inventory status and booking routes).
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Edit3, Receipt } from 'lucide-react'
import { Button } from '@/components/ui'
import { InventoryStatusDialog } from '@/components/inventory/InventoryStatusDialog'
import { UnitQuoteDialog } from '@/components/inventory/UnitQuoteDialog'
import type { InventoryItem } from '@/types/inventory'

export function PlotUnitActions({ unitId }: { unitId: string }) {
  const router = useRouter()
  const [item, setItem] = useState<InventoryItem | null>(null)
  const [mode, setMode] = useState<'status' | 'quote' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  async function open(next: 'status' | 'quote') {
    setError(null)
    if (item) return setMode(next)
    setLoading(true)
    const res = await fetch(`/api/inventory/${unitId}`).catch(() => null)
    const data = res?.ok ? await res.json().catch(() => null) : null
    setLoading(false)
    if (!data?.item) return setError(res?.status === 403 ? 'You don’t have access to change this unit.' : 'Could not load this unit. Try again.')
    setItem(data.item as InventoryItem); setMode(next)
  }
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" loading={loading && !mode} onClick={() => void open('status')}><Edit3 aria-hidden /> Hold / Book</Button>
        <Button size="sm" variant="secondary" disabled={loading} onClick={() => void open('quote')}><Receipt aria-hidden /> Quote</Button>
      </div>
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
      {mode === 'status' && item && <InventoryStatusDialog item={item} onClose={() => setMode(null)} onSuccess={() => { setItem(null); router.refresh() }} />}
      {mode === 'quote' && item && <UnitQuoteDialog unitId={unitId} orgId={item.org_id} onClose={() => setMode(null)} />}
    </div>
  )
}
