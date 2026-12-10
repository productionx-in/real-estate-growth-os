'use client'
// components/marketing/DemoModal.tsx — the short walkthrough request. Any ordinary link to /demo on a public page opens
// this instead of leaving the page (a click handler on the document; without JavaScript, or with a modifier key / new tab,
// the link still goes to the full form on /demo). Five fields, +91 mobile, no e-mail. Uses the native <dialog>, so focus
// is trapped, Escape closes it and the page behind is inert.
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CheckCircle2, Loader2, X } from 'lucide-react'
import { BUSINESS_TYPES, checkQuickDemo, quickDemoBody, type BusinessTypeId, type QuickDemoInput } from '@/lib/marketing/demo-quick'

const field = 'w-full px-3.5 py-3 text-[16px] rounded-xl border border-[var(--border-strong)] bg-white focus:outline-none focus:ring-2 focus:ring-[var(--brand-light)] focus:border-[var(--brand)]'
const labelCls = 'block text-[14px] font-medium mb-1.5'

export function DemoModalHost() {
  const ref = useRef<HTMLDialogElement>(null)
  const loadedAt = useRef(0)
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<BusinessTypeId | ''>('')
  const [status, setStatus] = useState<'idle' | 'sending' | 'done'>('idle')
  const [error, setError] = useState<{ field?: keyof QuickDemoInput; message: string } | null>(null)

  const show = useCallback(() => { setStatus('idle'); setError(null); loadedAt.current = Date.now(); setOpen(true) }, [])
  const hide = useCallback(() => setOpen(false), [])

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  // Intercept plain clicks on links to the full form. /demo itself shows the full form already.
  useEffect(() => {
    if (pathname === '/demo') return
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.('a[href="/demo"]') as HTMLAnchorElement | null
      if (!a || a.target === '_blank' || a.hasAttribute('download') || a.dataset.fullForm !== undefined) return
      // Capture phase, before Next's own <Link> handler (which would otherwise navigate and mark the click as handled).
      e.preventDefault(); e.stopPropagation()
      show()
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [pathname, show])

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const text = (k: string) => String(f.get(k) ?? '')
    const check = checkQuickDemo({ name: text('name'), company: text('company'), mobile: text('mobile'), businessType: type, teamSize: text('teamSize') })
    if (!check.ok) { setError({ field: check.field, message: check.error }); (e.currentTarget.elements.namedItem(check.field) as HTMLElement | null)?.focus(); return }
    setStatus('sending'); setError(null)
    try {
      const res = await fetch('/api/website/demo-request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(quickDemoBody(check.value, { formLoadTime: loadedAt.current, submissionTime: Date.now() }, text('website_url_hp'))),
      })
      const json = await res.json().catch(() => ({}))
      if (res.ok && json.success !== false) { setStatus('done'); return }
      setError({ message: json.error || 'Something went wrong. Please try again.' })
    } catch { setError({ message: 'Could not reach us. Check your connection and try again.' }) }
    setStatus('idle')
  }

  const bad = (k: keyof QuickDemoInput) => error?.field === k
  return (
    <dialog ref={ref} onClose={hide} onClick={(e) => { if (e.target === ref.current) hide() }} aria-labelledby="quick-demo-title"
      className="m-auto w-[min(92vw,30rem)] rounded-3xl border border-[var(--border)] bg-white p-0 text-[var(--foreground)] shadow-2xl backdrop:bg-slate-900/50 backdrop:backdrop-blur-[2px]">
      <div className="p-6 sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wider text-[var(--brand)]">Free walkthrough</p>
            <h2 id="quick-demo-title" className="mt-1 text-[22px] font-bold tracking-tight">Book a 15-minute live walkthrough</h2>
          </div>
          <button type="button" onClick={hide} aria-label="Close" className="-mr-2 -mt-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--foreground-muted)] hover:bg-[var(--surface-hover)]"><X className="h-5 w-5" aria-hidden="true" /></button>
        </div>

        {status === 'done' ? (
          <div role="status" className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" aria-hidden="true" />
            <p className="mt-3 text-[18px] font-bold">Thanks — we have your request</p>
            <p className="mt-1.5 text-[14px] text-[var(--foreground-muted)]">We will call or WhatsApp you within one working day to fix a time.</p>
            <button type="button" onClick={hide} className="mt-5 min-h-11 rounded-xl bg-[var(--ink)] px-5 text-[14px] font-semibold text-[#fff]">Close</button>
          </div>
        ) : (
          <form onSubmit={onSubmit} noValidate className="relative mt-5 space-y-4">
            <div>
              <label htmlFor="qd-name" className={labelCls}>Full name <span aria-hidden="true">*</span></label>
              <input id="qd-name" name="name" autoComplete="name" required maxLength={100} aria-invalid={bad('name')} className={field} />
            </div>
            <div>
              <label htmlFor="qd-company" className={labelCls}>Company name <span aria-hidden="true">*</span></label>
              <input id="qd-company" name="company" autoComplete="organization" required maxLength={100} aria-invalid={bad('company')} className={field} />
            </div>
            <div>
              <label htmlFor="qd-mobile" className={labelCls}>Mobile number <span aria-hidden="true">*</span></label>
              <div className={`flex overflow-hidden rounded-xl border bg-white focus-within:ring-2 focus-within:ring-[var(--brand-light)] ${bad('mobile') ? 'border-red-400' : 'border-[var(--border-strong)] focus-within:border-[var(--brand)]'}`}>
                <span className="flex items-center border-r border-[var(--border)] bg-[var(--surface-hover)] px-3.5 text-[16px] font-semibold" aria-hidden="true">+91</span>
                <input id="qd-mobile" name="mobile" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="98765 43210" required maxLength={16} aria-invalid={bad('mobile')} aria-describedby="qd-mobile-hint" className="w-full bg-transparent px-3.5 py-3 text-[16px] focus:outline-none" />
              </div>
              <p id="qd-mobile-hint" className="mt-1 text-[12px] text-[var(--foreground-subtle)]">We call or WhatsApp this number.</p>
            </div>
            <fieldset>
              <legend className={labelCls}>What best describes you? <span aria-hidden="true">*</span></legend>
              <div className="grid grid-cols-2 gap-2">
                {BUSINESS_TYPES.map((b) => (
                  <label key={b.id} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border px-2 py-2.5 text-center text-[14px] font-semibold transition-colors focus-within:ring-2 focus-within:ring-[var(--brand-light)] ${type === b.id ? 'border-[var(--brand)] bg-[var(--brand-light)] text-[var(--brand)]' : bad('businessType') ? 'border-red-400' : 'border-[var(--border-strong)] hover:bg-[var(--surface-hover)]'}`}>
                    <input type="radio" name="businessType" value={b.id} checked={type === b.id} onChange={() => setType(b.id)} className="sr-only" />
                    {b.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <label htmlFor="qd-team" className={labelCls}>Sales team size <span aria-hidden="true">*</span></label>
              <input id="qd-team" name="teamSize" type="number" inputMode="numeric" min={1} max={5000} defaultValue={5} required aria-invalid={bad('teamSize')} className={field} />
            </div>
            {/* Honeypot: hidden from people, filled by bots; the server discards submissions that fill it. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden"><label htmlFor="qd-hp">Leave this empty</label><input id="qd-hp" name="website_url_hp" type="text" tabIndex={-1} autoComplete="off" /></div>
            {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[14px] text-red-700">{error.message}</p>}
            <button type="submit" disabled={status === 'sending'} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand)] px-5 text-[15px] font-semibold text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-60">
              {status === 'sending' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Schedule my free demo →
            </button>
            <p className="text-center text-[12px] text-[var(--foreground-subtle)]">Used only to contact you about RE. Prefer to give more detail? <Link href="/demo" prefetch={false} data-full-form="" onClick={hide} className="font-semibold text-[var(--brand)] underline">Use the full form</Link></p>
          </form>
        )}
      </div>
    </dialog>
  )
}
