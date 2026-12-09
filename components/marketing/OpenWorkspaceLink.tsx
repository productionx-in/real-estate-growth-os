'use client'
// components/marketing/OpenWorkspaceLink.tsx — "Sign in", or "Open workspace →" for someone already signed in, without
// the page reading the session on the server (so the marketing pages stay static). Supabase's browser-readable
// session cookie (`sb-…-auth-token`, httpOnly: false by default in @supabase/ssr and not overridden in this app) is
// only checked for its NAME, never its value. The server still authorises everything; this only picks a label.
import Link from 'next/link'
import { useSyncExternalStore } from 'react'

const hasSession = () => document.cookie.split('; ').some((c) => /^sb-.+-auth-token/.test(c))
const subscribe = () => () => {}

export function OpenWorkspaceLink({ className, signedOutClassName = '' }: { className?: string; signedOutClassName?: string }) {
  // Server and first client render agree on "Sign in"; the label updates right after hydration.
  const signedIn = useSyncExternalStore(subscribe, hasSession, () => false)
  return signedIn
    ? <Link href="/select-org" prefetch={false} className={className}>Open workspace →</Link>
    : <Link href="/login" prefetch={false} className={`${className ?? ''} ${signedOutClassName}`}>Sign in</Link>
}
