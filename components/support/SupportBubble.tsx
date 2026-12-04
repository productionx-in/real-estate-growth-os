'use client'
// components/support/SupportBubble.tsx — Rio, the in-app Product Assistant for RE by PX. It helps people use the
// product (answers from /api/assistant, or the offline guide in lib/support/guide.ts), keeps real-estate answers brief,
// and hands over to Production X when it should: product support (a support case, a specialist) or real-estate
// guidance (the expert on WhatsApp, a 15-minute consultation). Destinations come only from configuration
// (lib/support/contact.ts handoffOptions); none is ever invented.
import * as React from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { CalendarCheck, LifeBuoy, Mail, MessageCircle, Paperclip, Phone, SendHorizontal, ThumbsDown, ThumbsUp, X, type LucideIcon } from 'lucide-react'
import { Parrot } from '@/components/support/Parrot'
import { handoffOptions, type HandoffKind, type HandoffOption } from '@/lib/support/contact'
import { answer, answerChip, suggestions, type GuideContext, type GuideLink } from '@/lib/support/guide'
import { cn } from '@/lib/utils/cn'
import { readRioOpacity, RIO_OPACITY_EVENT } from '@/lib/support/rio-prefs'
import { canImportProjects } from '@/lib/import/project-roles'
import { setPendingImportFile } from '@/lib/import/pending-file'
import type { MemberRole } from '@/types/database'

/** contacts: the website's expert WhatsApp and walkthrough link set in Console → Website content (override the env). */
type Props = { context: GuideContext; orgSlug?: string; orgName?: string; role?: MemberRole; contacts?: { expert?: string; walkthrough?: string } }
type Msg = { from: 'rio' | 'me'; text: string; links?: GuideLink[]; handoff?: boolean; handoffKind?: HandoffKind; id?: string; rating?: 1 | -1 }
const kindOf = (k: string | undefined): HandoffKind => (k === 'real_estate_expert' || k === 'expert' ? 'expert' : 'product')
const OPTION_ICON: Record<HandoffOption['id'], LucideIcon> = { support_case: LifeBuoy, specialist_whatsapp: MessageCircle, specialist_call: Phone, expert_whatsapp: MessageCircle, walkthrough: CalendarCheck, email: Mail }

const GREETING_KEY = 'repx-rio-greeted'
const HELLO: Record<GuideContext, string> = {
  website: 'Hi, I’m Rio 👋 I can tell you what RE by PX does and how it works for your sales team. What would you like to know?',
  auth: 'Hi, I’m Rio 👋 Trouble signing in? Ask me.',
  workspace: 'Hi, I’m Rio, your RE by PX assistant 👋 Tell me what you’re trying to do — I’ll show you where it is and walk you through it.',
}

export function SupportBubble({ context, orgSlug, orgName, role, contacts }: Props) {
  const pathname = usePathname() ?? '/'
  const router = useRouter()
  // Owners, admins and managers can hand Rio a brochure, layout picture or price sheet: it opens the importer's review
  // screen (Projects → Import with Rio). Rio itself never saves anything.
  const canAttach = context === 'workspace' && !!orgSlug && canImportProjects(role)
  const fileRef = React.useRef<HTMLInputElement>(null)
  const storeKey = `repx-rio-chat:${context}:${orgSlug ?? ''}`
  // One random id per browser session and context: groups the turns of a conversation for research. No identity.
  const [conversationId] = React.useState(() => {
    if (typeof window === 'undefined') return ''
    const k = `${storeKey}:id`
    try { const v = sessionStorage.getItem(k); if (v) return v; const n = crypto.randomUUID(); sessionStorage.setItem(k, n); return n } catch { return crypto.randomUUID() }
  })
  const [open, setOpen] = React.useState(false)
  // How visible the bubble is when closed (Settings → Profile → Rio); hover, focus and opening make it solid.
  const [opacity, setOpacity] = React.useState(100)
  React.useEffect(() => {
    setOpacity(readRioOpacity())
    const on = (e: Event) => setOpacity(Number((e as CustomEvent).detail))
    window.addEventListener(RIO_OPACITY_EVENT, on)
    return () => window.removeEventListener(RIO_OPACITY_EVENT, on)
  }, [])
  const [greet, setGreet] = React.useState(false)
  const [typing, setTyping] = React.useState(false)
  const [input, setInput] = React.useState('')
  // This session's conversation; only rendered once the panel is opened, so reading storage here is hydration-safe.
  const [msgs, setMsgs] = React.useState<Msg[]>(() => {
    if (typeof window === 'undefined') return []
    try { return JSON.parse(sessionStorage.getItem(storeKey) ?? '[]') as Msg[] } catch { return [] }
  })
  const listRef = React.useRef<HTMLDivElement>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const buttonRef = React.useRef<HTMLButtonElement>(null)
  const panelRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    try { if (msgs.length) sessionStorage.setItem(storeKey, JSON.stringify(msgs.slice(-30))) } catch { /* ignore */ }
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [msgs, typing, storeKey])

  // One gentle hello per session, outside a workspace.
  React.useEffect(() => {
    if (context === 'workspace') return
    let seen = false
    try { seen = sessionStorage.getItem(GREETING_KEY) === '1' } catch { /* ignore */ }
    if (seen) return
    const t = setTimeout(() => setGreet(true), 5000)
    return () => clearTimeout(t)
  }, [context])
  const dismissGreeting = () => { setGreet(false); try { sessionStorage.setItem(GREETING_KEY, '1') } catch { /* ignore */ } }

  React.useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); setTimeout(() => buttonRef.current?.focus(), 0) } }
    const onDown = (e: MouseEvent) => { if (!panelRef.current?.contains(e.target as Node) && !buttonRef.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('keydown', onKey); window.addEventListener('mousedown', onDown)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onDown) }
  }, [open])

  async function ask(text: string, viaChip = false) {
    const q = text.trim()
    if (!q || typing) return
    setInput('')
    const history = [...msgs, { from: 'me' as const, text: q }]
    setMsgs(history)
    setTyping(true)
    const local = () => {
      const a = (viaChip ? answerChip(q, context, orgSlug) : null) ?? answer(q, context, orgSlug, role)
      return a
        ? { from: 'rio' as const, text: a.text, links: a.links, handoff: a.handoff !== null, handoffKind: a.handoff ?? undefined }
        : { from: 'rio' as const, text: context === 'workspace' ? 'Let me get the right person from our team on this — the quickest way is below.' : 'That one’s best answered by our team — they can walk you through it on a quick call:', handoff: true, handoffKind: 'product' as const }
    }
    let reply: Msg
    try {
      // AI answers (when switched on); anything unusual falls back to the offline guide.
      const res = await fetch('/api/assistant', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId, context, path: pathname, orgSlug, messages: history.slice(-10).map((m) => ({ role: m.from === 'me' ? 'user' : 'assistant', text: m.text.slice(0, 800) })) }),
      })
      if (!res.ok) throw new Error(String(res.status))
      const r = await res.json() as { answer: string; links: GuideLink[]; handoff: boolean; handoffKind?: string; callbackSaved?: boolean; messageId?: string | null }
      reply = { from: 'rio', text: r.callbackSaved ? `${r.answer}\n\n✓ Done — our team has your details and will call you.` : r.answer, links: r.links, handoff: r.handoff, handoffKind: kindOf(r.handoffKind), id: r.messageId ?? undefined }
    } catch {
      await new Promise((ok) => setTimeout(ok, 350))
      reply = local()
    }
    setTyping(false)
    setMsgs((m) => [...m, reply])
  }

  async function rate(index: number, rating: 1 | -1) {
    const m = msgs[index]
    if (!m?.id || m.rating) return
    setMsgs((all) => all.map((x, i) => (i === index ? { ...x, rating } : x)))
    try { await fetch('/api/assistant/rate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conversationId, messageId: m.id, rating }) }) } catch { /* best effort */ }
  }

  const chips = suggestions(context, pathname)
  const page = orgName ? `${orgName} workspace` : undefined

  // Human help, by what is needed: product support (support case, Production X Specialist) or real-estate guidance
  // (the expert on WhatsApp, a 15-minute consultation). Only configured destinations appear.
  const HandoffButtons = ({ kind }: { kind: HandoffKind }) => (
    <div className="flex flex-wrap gap-2">
      {handoffOptions(kind, { orgSlug: context === 'workspace' ? orgSlug : undefined, page, env: contacts }).map((o, i) => {
        const Icon = OPTION_ICON[o.id]
        const cls = cn('inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium',
          i === 0 ? 'bg-chat-action text-chat-action-foreground hover:bg-chat-action-hover' : 'border border-default bg-surface hover:bg-surface-hover')
        return o.external
          ? <a key={o.id} href={o.href} target={o.href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" className={cls}><Icon className="size-4" aria-hidden="true" />{o.label}</a>
          : <Link key={o.id} href={o.href} onClick={() => setOpen(false)} className={cls}><Icon className="size-4" aria-hidden="true" />{o.label}</Link>
      })}
    </div>
  )
  const footer = handoffOptions('product', { orgSlug: context === 'workspace' ? orgSlug : undefined, page }).slice(0, 2)

  return (
    <div style={!open && opacity > 0 && opacity < 100 ? { opacity: opacity / 100 } : undefined}
      className={cn('fixed right-4 z-40 flex flex-col items-end gap-3 transition-opacity md:right-6',
      !open && opacity > 0 && opacity < 100 && 'hover:!opacity-100 focus-within:!opacity-100',
      !open && opacity === 0 && 'hidden',
      context === 'workspace' ? 'bottom-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom)+12px)] md:bottom-6' : 'bottom-4 md:bottom-6')}>
      {open && (
        <div ref={panelRef} role="dialog" aria-label="Rio, RE by PX product assistant"
          className="flex h-[min(680px,calc(100dvh-2rem-env(safe-area-inset-bottom)))] w-[min(420px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-3xl border border-default bg-surface text-foreground shadow-lg">
          {/* header */}
          <div className="flex items-center gap-3 bg-chat-action px-4 py-3 text-chat-action-foreground">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-surface"><Parrot className="size-9" animated /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold leading-tight">Rio</p>
              <p className="flex items-center gap-1.5 text-[12px] opacity-90"><span className="size-2 rounded-full bg-[var(--parrot-body)]" aria-hidden="true" />RE by PX product assistant</p>
            </div>
            <button type="button" aria-label="Close" onClick={() => { setOpen(false); setTimeout(() => buttonRef.current?.focus(), 0) }} className="grid size-10 place-items-center rounded-full hover:bg-chat-action-hover">
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>

          {/* conversation */}
          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto overscroll-contain bg-surface-muted px-4 py-4" aria-live="polite">
            <Bubble from="rio">{HELLO[context]}</Bubble>
            {msgs.map((m, i) => (
              <div key={i} className="space-y-2">
                <Bubble from={m.from}>{m.text}</Bubble>
                {m.links && m.links.length > 0 && (
                  <div className="flex flex-wrap gap-2 pl-1">
                    {m.links.map((l) => <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="inline-flex min-h-9 items-center rounded-full border border-default bg-surface px-3.5 text-[13px] font-medium text-brand hover:bg-surface-hover">{l.label} →</Link>)}
                  </div>
                )}
                {m.handoff && <div className="pl-1"><HandoffButtons kind={m.handoffKind ?? 'product'} /></div>}
                {m.from === 'rio' && m.id && (
                  <div className="flex items-center gap-1 pl-1 text-[12px] text-muted">
                    {m.rating ? <span>Thanks for the feedback</span> : <>
                      <span className="mr-1">Helpful?</span>
                      <button type="button" aria-label="Helpful" onClick={() => rate(i, 1)} className="grid size-8 place-items-center rounded-full hover:bg-surface-hover"><ThumbsUp className="size-4" aria-hidden="true" /></button>
                      <button type="button" aria-label="Not helpful" onClick={() => rate(i, -1)} className="grid size-8 place-items-center rounded-full hover:bg-surface-hover"><ThumbsDown className="size-4" aria-hidden="true" /></button>
                    </>}
                  </div>
                )}
              </div>
            ))}
            {typing && <Bubble from="rio"><span className="inline-flex gap-1 py-1" aria-label="Rio is typing"><Dot /><Dot d="150ms" /><Dot d="300ms" /></span></Bubble>}
            {/* Starter questions until the person asks their own; then the conversation gets the room. */}
            {!typing && !msgs.some((m) => m.from === 'me') && (
              <div className="flex flex-wrap gap-2 pt-1">
                {chips.map((c) => (
                  <button key={c} type="button" onClick={() => ask(c, true)} className="min-h-9 rounded-full border border-[var(--parrot-body-2)] bg-surface px-3.5 text-[13px] font-medium text-foreground hover:bg-surface-hover">{c}</button>
                ))}
              </div>
            )}
          </div>

          {/* composer */}
          <form className="flex items-center gap-2 border-t border-default bg-surface p-2.5" onSubmit={(e) => { e.preventDefault(); ask(input) }}>
            {canAttach && (
              <>
                <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.csv,.xlsx" className="sr-only" tabIndex={-1} aria-hidden="true"
                  onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; setPendingImportFile(f); e.target.value = ''; setOpen(false); router.push(`/${orgSlug}/projects/import`) }} />
                <button type="button" aria-label="Import a brochure, layout or price sheet" title="Import a brochure, layout or price sheet" onClick={() => fileRef.current?.click()}
                  className="grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-hover hover:text-foreground">
                  <Paperclip className="size-5" aria-hidden="true" />
                </button>
              </>
            )}
            <label htmlFor="rio-q" className="sr-only">Ask Rio a question</label>
            <input id="rio-q" ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} maxLength={300} autoComplete="off" placeholder="Ask Rio a question…"
              className="min-h-11 flex-1 rounded-full border border-default bg-surface-muted px-4 text-[14px] outline-none focus:border-[var(--chat-action)]" />
            <button type="submit" aria-label="Send" disabled={!input.trim() || typing}
              className="grid size-11 shrink-0 place-items-center rounded-full bg-chat-action text-chat-action-foreground hover:bg-chat-action-hover disabled:opacity-50">
              <SendHorizontal className="size-5" aria-hidden="true" />
            </button>
          </form>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-default bg-surface px-4 py-2 text-[12px] text-muted">
            <span>Rio is RE by PX’s virtual assistant. It can’t see or change your records. Chats are saved to improve RE — please don’t share passwords or payment details. Want a person?</span>
            {footer.map((o) => o.external
              ? <a key={o.id} href={o.href} target={o.href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" className="inline-flex min-h-8 items-center font-medium text-foreground underline-offset-2 hover:underline">{o.label}</a>
              : <Link key={o.id} href={o.href} onClick={() => setOpen(false)} className="inline-flex min-h-8 items-center font-medium text-foreground underline-offset-2 hover:underline">{o.label}</Link>)}
          </p>
        </div>
      )}

      {greet && !open && (
        <div className="relative hidden max-w-[250px] rounded-3xl rounded-br-md border sm:block border-default bg-surface px-4 py-3 text-[13px] text-foreground shadow-md">
          <button type="button" aria-label="Dismiss" onClick={dismissGreeting} className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full border border-default bg-surface text-muted hover:text-foreground">
            <X className="size-3" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => { dismissGreeting(); setOpen(true) }} className="text-left">
            Hi, I’m Rio! Questions about RE by PX? <span className="font-semibold text-brand">Ask me</span>
          </button>
        </div>
      )}

      {/* The launcher steps aside while the chat is open (the panel has its own close), so it never covers the panel. */}
      {!open && (
        <button ref={buttonRef} type="button" onClick={() => { dismissGreeting(); setOpen(true) }}
          aria-expanded={false} aria-haspopup="dialog" aria-label="Ask Rio, the RE by PX assistant"
          className="group relative grid size-14 place-items-center rounded-full bg-surface shadow-lg ring-1 ring-[var(--border)] transition-transform duration-200 hover:-translate-y-0.5 hover:scale-105 md:size-16">
          <span className="rio-bob"><Parrot className="size-[44px] md:size-[52px]" animated /></span>
          <span className="absolute right-1 top-1 size-3.5 rounded-full border-2 border-[var(--surface)] bg-[var(--parrot-body)]" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

function Bubble({ from, children }: { from: 'rio' | 'me'; children: React.ReactNode }) {
  return (
    <div className={cn('flex', from === 'me' ? 'justify-end' : 'justify-start')}>
      <div className={cn('max-w-[85%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-[14px] leading-relaxed shadow-sm',
        from === 'me' ? 'rounded-tr-md bg-[var(--chat-mine)] text-foreground' : 'rounded-tl-md bg-surface text-foreground')}>
        {children}
      </div>
    </div>
  )
}
function Dot({ d = '0ms' }: { d?: string }) {
  return <span className="size-2 animate-bounce rounded-full bg-[var(--foreground-subtle)]" style={{ animationDelay: d }} />
}
