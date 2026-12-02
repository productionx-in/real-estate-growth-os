// lib/auth/portal-client.ts — browser side of the portal check (lib/auth/portal.ts): right after a password sign-in,
// ask the server whether this account belongs on the page used. On the wrong page the server has already ended the
// session; this throws its message so the form shows it.
export async function checkPortal(portal: 'staff' | 'client'): Promise<void> {
  const res = await fetch('/api/auth/portal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ portal }) })
  if (res.ok) return
  const body = await res.json().catch(() => ({})) as { error?: string }
  throw new Error(body.error || 'Sign-in could not be completed. Try again.')
}
