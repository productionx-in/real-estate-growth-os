'use client'
// components/walk-in/WalkInForm.tsx — the one-screen check-in a walk-in (or the receptionist, on a tablet) fills in at the
// site. Name, mobile, and what they are looking for. After sending it shows the thank-you; in kiosk mode (?kiosk=1) it
// returns to a blank form so the next visitor can start.
import { useEffect, useRef, useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { Alert, Button, Field, Input, Select } from '@/components/ui'

export function WalkInForm({ token, interests, kiosk }: { token: string; interests: string[]; kiosk: boolean }) {
  const [name, setName] = useState('')
  const [mobile, setMobile] = useState('')
  const [interest, setInterest] = useState('')
  const [website, setWebsite] = useState('') // honeypot: people never see or fill it
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [thanks, setThanks] = useState<string | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!thanks || !kiosk) return
    const t = window.setTimeout(() => { setThanks(null); setName(''); setMobile(''); setInterest(''); nameRef.current?.focus() }, 6000)
    return () => window.clearTimeout(t)
  }, [thanks, kiosk])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      const res = await fetch(`/api/public/walk-in/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mobile, interest: interest || undefined, website }) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) setError(out.error ?? 'Something went wrong. Please try again.')
      else setThanks(out.message ?? 'Thank you.')
    } catch { setError('We could not reach the server. Please try again.') } finally { setBusy(false) }
  }

  if (thanks) {
    return (
      <div role="status" className="flex flex-col items-center gap-3 py-8 text-center">
        <CheckCircle2 className="size-12 text-success" aria-hidden />
        <p className="text-[18px] font-semibold text-foreground">{thanks}</p>
        {kiosk ? <p className="text-[13px] text-muted">The next visitor can check in in a moment.</p> : <p className="text-[13px] text-muted">You can close this page.</p>}
      </div>
    )
  }
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Your name" required><Input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={100} required /></Field>
      <Field label="Mobile number" required hint="10 digits, we will not share it."><Input value={mobile} onChange={(e) => setMobile(e.target.value)} type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={20} required placeholder="98765 43210" /></Field>
      {interests.length > 0 && (
        <Field label="What are you looking for?">
          <Select value={interest} onChange={(e) => setInterest(e.target.value)}>
            <option value="">Not sure yet</option>
            {interests.map((i) => <option key={i} value={i}>{i}</option>)}
          </Select>
        </Field>
      )}
      <div className="sr-only" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label></div>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? 'Checking you in…' : 'Check in'}</Button>
      <p className="text-center text-[12px] text-subtle">By checking in you agree that our sales team may contact you about this project.</p>
    </form>
  )
}
