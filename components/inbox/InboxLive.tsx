'use client'
// components/inbox/InboxLive.tsx — keeps the inbox current (refresh every 60 s, and not at all while the tab is hidden) and
// marks the open conversation as read.
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

export function InboxLive({ orgId, conversationId, unread }: { orgId: string; conversationId: string | null; unread: number }) {
  const router = useRouter()
  useEffect(() => {
    let t: ReturnType<typeof setInterval> | null = null
    const stop = () => { if (t) { clearInterval(t); t = null } }
    const start = () => { stop(); t = setInterval(() => router.refresh(), 60_000) }
    if (!document.hidden) start()
    // Hidden tab: no timer. Back in view: refresh once, then every 60 s again.
    const onVisible = () => { if (document.hidden) stop(); else { router.refresh(); start() } }
    document.addEventListener('visibilitychange', onVisible)
    return () => { stop(); document.removeEventListener('visibilitychange', onVisible) }
  }, [router])
  useEffect(() => {
    if (!conversationId || unread === 0) return
    fetch(`/api/whatsapp/conversations/${conversationId}/read`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId }),
    }).then((r) => { if (r.ok) router.refresh() }).catch(() => {})
  }, [conversationId, unread, orgId, router])
  return null
}
