'use client'
// components/layout/FreshAfterSave.tsx — mounted once in the workspace and Console layouts. A successful save to our
// API refreshes the server components on screen (router.refresh(), batched) and API reads skip the browser cache, so
// phones show changes without a reload. Rules and behaviour: lib/client/fresh-after-save.ts.
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { installFreshAfterSave } from '@/lib/client/fresh-after-save'

export function FreshAfterSave() {
  const router = useRouter()
  useEffect(() => installFreshAfterSave(window, () => router.refresh()), [router])
  return null
}
