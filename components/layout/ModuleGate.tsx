'use client'
// components/layout/ModuleGate.tsx — a page of a module this workspace's plan doesn't include (switched off by RE
// in the console) shows a plain explanation instead of a half-working screen. The server already refuses the module's
// APIs (lib/auth/entitlements.ts requireModule); this only covers someone opening the address directly.
// A module the workspace's owners/admins hid (Settings → Modules) gets its own screen: it is a preference, not a plan
// limit, so admins get a way to show it again and nobody is told to contact RE.
import Link from 'next/link'
import { useSelectedLayoutSegment } from 'next/navigation'
import { EyeOff, Lock } from 'lucide-react'
import { MODULE_OF_SEGMENT } from '@/lib/navigation/nav'

export function ModuleGate({ disabled, hidden = [], canShow = false, orgSlug, labels, children }: {
  disabled: string[]; hidden?: string[]; canShow?: boolean; orgSlug: string; labels: Record<string, string>; children: React.ReactNode
}) {
  const segment = useSelectedLayoutSegment()
  const mod = segment ? MODULE_OF_SEGMENT[segment] : undefined
  if (mod && !disabled.includes(mod) && hidden.includes(mod)) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center px-6 py-20 text-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-surface-muted text-muted"><EyeOff className="size-5" aria-hidden="true" /></span>
        <h1 className="mt-4 text-[18px] font-semibold text-foreground">{labels[mod] ?? 'This module'} is hidden in your workspace</h1>
        <p className="mt-2 text-[14px] text-muted">{canShow ? 'You hid it under Settings → Modules. Your data is kept, and anything automatic keeps running.' : 'An owner or admin hid it for your team. Ask them if you need it.'}</p>
        {canShow
          ? <Link href={`/${orgSlug}/settings/modules`} className="btn-primary mt-6 inline-flex min-h-10 items-center rounded-lg bg-brand px-4 text-[13px] font-medium text-brand-foreground hover:bg-brand-hover">Manage modules</Link>
          : <Link href={`/${orgSlug}`} className="mt-6 text-[14px] font-medium text-brand hover:underline">Back to home</Link>}
      </div>
    )
  }
  if (!mod || !disabled.includes(mod) || mod === 'teams') return <>{children}</>
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-6 py-20 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-surface-muted text-muted"><Lock className="size-5" aria-hidden="true" /></span>
      <h1 className="mt-4 text-[18px] font-semibold text-foreground">{labels[mod] ?? 'This module'} isn’t in your plan</h1>
      <p className="mt-2 text-[14px] text-muted">Your RE account manager can turn it on. See what’s included under Plan &amp; billing.</p>
      <Link href={`/${orgSlug}`} className="mt-6 text-[14px] font-medium text-brand hover:underline">Back to home</Link>
    </div>
  )
}
