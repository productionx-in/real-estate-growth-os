'use client'
// components/marketing/FieldSalesPreview.tsx — "Your entire sales day on one phone": a phone and six steps that
// advance on their own, and that a visitor can pick. Every step shows something the app really does (the Today
// queue and calling desk, lead filters, the lead timeline with linked units, fair rotation, shared links). All names and
// figures are sample data, labelled as such. Auto-advance stops while the pointer or focus is inside, once a step is
// chosen, and for visitors who ask for reduced motion.
import { useEffect, useRef, useState } from 'react'
import { CalendarClock, CheckCircle2, Filter, Link2, MessageCircle, Phone, Users } from 'lucide-react'

export const FIELD_STEPS = [
  { id: 'today', title: 'Today queue', body: 'Calls due, follow-ups and site visits in one list, the buyer to call first at the top.' },
  { id: 'filters', title: 'Smart lead filters', body: 'Narrow by project, source, stage or salesperson, and keep the view you use every day.' },
  { id: 'timeline', title: 'Lead timeline and unit link', body: 'Every call, note and visit in order, with the units the buyer has been shown.' },
  { id: 'calling', title: 'One-tap calling desk', body: 'Call or WhatsApp, tap the outcome, and the next follow-up is scheduled for you.' },
  { id: 'rotation', title: 'Fair lead rotation', body: 'New leads share out by turn, with daily caps and on-duty status, so no one is skipped.' },
  { id: 'share', title: 'Plot and unit links', body: 'Share a project, plot or cost-sheet link and see when the buyer opens it.' },
] as const
type StepId = (typeof FIELD_STEPS)[number]['id']

const stat = 'rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5'
const CARD = 'rounded-xl border border-[var(--border)] bg-[var(--surface)]'

function Screen({ id }: { id: StepId }) {
  if (id === 'today') return (
    <>
      <div className="grid grid-cols-2 gap-2">
        {[['Calls due', '12', 'text-[var(--brand)]'], ['Follow-ups', '8', 'text-warning'], ['Site visits', '3', 'text-foreground'], ['New leads', '5', 'text-success']].map(([l, v, c]) => (
          <div key={l} className={stat}><p className={`text-[17px] font-extrabold ${c}`}>{v}</p><p className="text-[10px] font-medium text-[var(--foreground-muted)]">{l}</p></div>
        ))}
      </div>
      <div className="rounded-xl bg-[var(--brand)] p-3 text-white">
        <div className="flex items-center justify-between text-[10px]"><span className="font-bold uppercase tracking-wider opacity-80">Call now</span><span className="rounded bg-white/20 px-1.5 py-0.5 font-semibold">New</span></div>
        <p className="mt-1.5 text-[13px] font-extrabold">Rohan Iyer · 3 BHK</p>
        <p className="text-[10px] opacity-85">Website enquiry · 4 min ago</p>
        <div className="mt-2 flex gap-1.5 text-[10px] font-bold"><span className="flex-1 rounded-lg bg-white py-1.5 text-center text-[var(--brand)]">Call</span><span className="flex-1 rounded-lg bg-white/20 py-1.5 text-center">WhatsApp</span></div>
      </div>
    </>
  )
  if (id === 'filters') return (
    <>
      <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
        {['Project: Green Acres', 'Source: Meta', 'Stage: Contacted', 'Mine'].map((c) => <span key={c} className="inline-flex items-center gap-1 rounded-full bg-[var(--brand-light)] px-2 py-1 text-[var(--brand)]"><Filter className="size-2.5" aria-hidden="true" />{c}</span>)}
      </div>
      {[['Neha K.', 'Meta · 2 days', 'Contacted'], ['Arjun M.', 'Meta · 3 days', 'Contacted'], ['Priya S.', 'Meta · 5 days', 'Visit booked']].map(([n, m, s]) => (
        <div key={n} className={`${CARD} flex items-center gap-2 p-2.5`}><span className="grid size-7 place-items-center rounded-full bg-[var(--brand)] text-[10px] font-bold text-white">{n[0]}</span><div className="min-w-0 flex-1"><p className="text-[11px] font-bold">{n}</p><p className="text-[10px] text-[var(--foreground-muted)]">{m}</p></div><span className="rounded-full bg-[var(--surface-hover)] px-2 py-0.5 text-[9px] font-semibold">{s}</span></div>
      ))}
    </>
  )
  if (id === 'timeline') return (
    <>
      <div className={`${CARD} p-2.5`}><p className="text-[12px] font-extrabold">Priya S.</p><p className="text-[10px] text-[var(--foreground-muted)]">Interested in 2 BHK · East facing</p></div>
      <ol className="space-y-2 border-l-2 border-[var(--border)] pl-3 text-[10px]">
        {[['Today', 'Site visit booked, Sat 11 AM'], ['Yesterday', 'Call: interested, wants a cost sheet'], ['Mon', 'Enquiry from the project page']].map(([w, t]) => <li key={w}><p className="font-bold">{w}</p><p className="text-[var(--foreground-muted)]">{t}</p></li>)}
      </ol>
      <div className={`${CARD} p-2.5 text-[10px]`}><p className="font-bold">Units shown</p><p className="mt-0.5 text-[var(--foreground-muted)]">B-204 · 2 BHK · East · Available</p></div>
    </>
  )
  if (id === 'calling') return (
    <>
      <div className={`${CARD} p-3`}><p className="text-[13px] font-extrabold">Arjun M.</p><p className="text-[10px] text-[var(--foreground-muted)]">Follow-up due · last call 2 days ago</p>
        <div className="mt-2 flex gap-1.5 text-[10px] font-bold"><span className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--brand)] py-1.5 text-white"><Phone className="size-3" aria-hidden="true" />Call</span><span className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-success-bg py-1.5 text-success"><MessageCircle className="size-3" aria-hidden="true" />WhatsApp</span></div></div>
      <p className="text-[10px] font-bold text-[var(--foreground-muted)]">Tap the outcome</p>
      <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">{['No answer', 'Busy', 'Callback 5 PM', 'Interested', 'Visit booked'].map((o, i) => <span key={o} className={`rounded-full border px-2 py-1 ${i === 3 ? 'border-[var(--brand)] bg-[var(--brand-light)] text-[var(--brand)]' : 'border-[var(--border-strong)]'}`}>{o}</span>)}</div>
      <p className="inline-flex items-center gap-1 text-[10px] font-semibold text-success"><CheckCircle2 className="size-3" aria-hidden="true" />Follow-up set for tomorrow 10 AM</p>
    </>
  )
  if (id === 'rotation') return (
    <>
      <p className="text-[10px] font-bold text-[var(--foreground-muted)]">Next lead goes to</p>
      {[['Sunita', 'On duty', '6 of 10 today', true], ['Vikram', 'On duty', '7 of 10 today', false], ['Meera', 'Off duty', '—', false]].map(([n, d, c, next]) => (
        <div key={String(n)} className={`${CARD} flex items-center gap-2 p-2.5 ${next ? 'ring-2 ring-[var(--brand)]' : ''}`}><Users className="size-3.5 text-[var(--brand)]" aria-hidden="true" /><div className="flex-1"><p className="text-[11px] font-bold">{n}{next ? ' · next' : ''}</p><p className="text-[10px] text-[var(--foreground-muted)]">{d} · {c}</p></div></div>
      ))}
      <p className="text-[10px] text-[var(--foreground-muted)]">Rules decide the team; rotation decides the person.</p>
    </>
  )
  return (
    <>
      <div className={`${CARD} p-3`}><p className="inline-flex items-center gap-1 text-[10px] font-bold text-[var(--brand)]"><Link2 className="size-3" aria-hidden="true" />Plot link</p><p className="mt-1 text-[12px] font-extrabold">Plot 41 · 200 sq yd · East</p><p className="text-[10px] text-[var(--foreground-muted)]">Green Acres · Available</p></div>
      <div className="rounded-xl bg-success-bg p-2.5 text-[10px] font-semibold text-success">Opened by the buyer · 2 minutes ago</div>
      <div className={`${CARD} p-2.5 text-[10px]`}><p className="inline-flex items-center gap-1 font-bold"><CalendarClock className="size-3" aria-hidden="true" />Suggested next step</p><p className="mt-0.5 text-[var(--foreground-muted)]">Follow up now while the link is fresh.</p></div>
    </>
  )
}

export function FieldSalesPreview({ intervalMs = 5200 }: { intervalMs?: number }) {
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const [chosen, setChosen] = useState(false)
  const reduced = useRef(false)
  useEffect(() => { reduced.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches }, [])
  useEffect(() => {
    if (paused || chosen) return
    const t = window.setInterval(() => { if (!reduced.current) setI((n) => (n + 1) % FIELD_STEPS.length) }, intervalMs)
    return () => window.clearInterval(t)
  }, [paused, chosen, intervalMs])
  const step = FIELD_STEPS[i]

  return (
    <div className="grid items-center gap-8 md:grid-cols-12" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocusCapture={() => setPaused(true)} onBlurCapture={() => setPaused(false)}>
      <div className="flex justify-center md:col-span-5">
        <div className="relative w-[272px] rounded-[2.75rem] bg-[var(--ink)] p-[9px] shadow-2xl">
          <div className="flex h-[500px] flex-col overflow-hidden rounded-[2.25rem] bg-[var(--background)] text-[var(--foreground)]">
            <div className="flex items-center justify-between bg-[var(--surface)] px-5 pb-2 pt-2.5 text-[10px] font-bold"><span>9:41</span><span className="mx-auto h-4 w-20 rounded-full bg-[var(--ink)]" aria-hidden="true" /><span className="text-[9px] text-[var(--foreground-muted)]">Sample</span></div>
            <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 pb-2.5">
              <span className="flex items-center gap-2"><span className="grid size-6 place-items-center rounded-md bg-[var(--brand)] text-[10px] font-extrabold text-white" aria-hidden="true">RE</span><span className="text-[12px] font-extrabold">{step.title}</span></span>
              <span className="rounded-full bg-success-bg px-2 py-0.5 text-[10px] font-bold text-success">● Live</span>
            </div>
            <div key={step.id} className="mk-screen flex-1 space-y-2.5 overflow-hidden p-3.5"><Screen id={step.id} /></div>
            <div className="border-t border-[var(--border)] bg-[var(--surface)] px-4 pb-2 pt-2"><div className="grid grid-cols-4 text-center text-[9px] font-bold text-[var(--foreground-subtle)]"><span className="text-[var(--brand)]">Today</span><span>Leads</span><span>Inventory</span><span>Rio</span></div><div className="mx-auto mt-2 h-1 w-24 rounded-full bg-[var(--ink)]" aria-hidden="true" /></div>
          </div>
        </div>
      </div>
      <div className="md:col-span-7">
        <ol className="space-y-2.5" aria-label="Six steps of a salesperson's day">
          {FIELD_STEPS.map((s, n) => (
            <li key={s.id}>
              <button type="button" aria-current={n === i ? 'step' : undefined} onClick={() => { setI(n); setChosen(true) }}
                className={`relative min-h-12 w-full overflow-hidden rounded-xl border-2 p-3.5 text-left transition-colors ${n === i ? 'border-[var(--brand)] bg-[var(--brand-light)]' : 'border-[var(--border)] hover:border-[var(--border-strong)]'}`}>
                <span className="text-[15px] font-bold">{String(n + 1).padStart(2, '0')} · {s.title}</span>
                {n === i && <span className="mt-1 block text-[14px] text-[var(--foreground-muted)]">{s.body}</span>}
                {n === i && !paused && !chosen && <span aria-hidden="true" className="mk-timer absolute inset-x-0 bottom-0 h-0.5 bg-[var(--brand)]" style={{ animationDuration: `${intervalMs}ms` }} />}
              </button>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-[12px] text-[var(--foreground-subtle)]">Sample names and figures. Works in any phone browser and installs to the home screen.</p>
      </div>
    </div>
  )
}
