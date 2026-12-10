// lib/email/alert-recipients.ts — where Platform Owner alerts ("RE e-mail", "RE payments") are delivered.
// ALERT_EMAIL (one address, or several separated by commas) overrides the owners' sign-in addresses, so alerts can go
// to a shared alias while logins stay where they are. Unset or invalid → the owners' own addresses, as before.
// Pure: the caller supplies the fallback. Never logs or returns anything but addresses.
const ADDRESS = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/

export function alertRecipients(fallback: string[], env: Record<string, string | undefined> = process.env): string[] {
  const set = (env.ALERT_EMAIL ?? '').split(',').map((s) => s.trim()).filter((s) => ADDRESS.test(s))
  const seen = new Set<string>()
  const out = (set.length ? set : fallback).filter((a) => { const k = a.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true })
  return out
}
