'use client'
// components/platform/pricing/usePost.ts — posts one action to /api/platform/pricing and refreshes the page.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from '@/components/ui/toast'

export function usePricingAction() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  async function run(body: Record<string, unknown>, success: string): Promise<boolean> {
    setBusy(true)
    try {
      const res = await fetch('/api/platform/pricing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
      const out = res ? await res.json().catch(() => ({})) : {}
      if (!res?.ok) { toast.error(out.error ?? 'Could not save. Please try again.'); return false }
      toast.success(success); router.refresh(); return true
    } finally { setBusy(false) }
  }
  return { busy, run }
}
