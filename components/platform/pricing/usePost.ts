'use client'
// components/platform/pricing/usePost.ts — posts actions to /api/platform/pricing (unchanged API) and refreshes the page.
// run(): one action with a toast. runSteps(): several actions in order (e.g. new price version, then website details),
// stopping at the first failure and saying exactly which steps were saved.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from '@/components/ui/toast'

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('/api/platform/pricing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const out = res ? await res.json().catch(() => ({})) : {}
  return res?.ok ? { ok: true } : { ok: false, error: out.error ?? 'Could not save. Please try again.' }
}

export function usePricingAction() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  async function run(body: Record<string, unknown>, success: string): Promise<boolean> {
    setBusy(true)
    try {
      const r = await post(body)
      if (!r.ok) { toast.error(r.error!); return false }
      toast.success(success); router.refresh(); return true
    } finally { setBusy(false) }
  }
  async function runSteps(steps: { body: Record<string, unknown>; label: string }[], success: string): Promise<boolean> {
    if (!steps.length) return true
    setBusy(true)
    const done: string[] = []
    try {
      for (const s of steps) {
        const r = await post(s.body)
        if (!r.ok) {
          toast.error(done.length ? `${done.join(' and ')} saved, but ${s.label} failed: ${r.error}` : r.error!)
          if (done.length) router.refresh()
          return false
        }
        done.push(s.label)
      }
      toast.success(success); router.refresh(); return true
    } finally { setBusy(false) }
  }
  return { busy, run, runSteps }
}
