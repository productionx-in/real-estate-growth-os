// components/marketing/motion/BeforeAfterCard.tsx — "Without RE" (a collage of scattered tools and conflicts) beside
// "With RE" (an animated node pipeline: sources → one routed inbox → what the team does next). CSS-only motion
// (transform / opacity / stroke-dashoffset); illustration with sample wording, no logos and no figures.
import { Check, X } from 'lucide-react'

const SOURCES = ['Website', 'Ads', 'Portals', 'WhatsApp', 'Imports']
const OUT = ['Call and follow-up', 'Cost sheet', 'Site visit']
// Connector geometry (viewBox 0 0 300 …): five sources into the hub, the hub out to three actions.
const XS = [30, 90, 150, 210, 270]
const inPath = (x: number) => `M${x} 0 C ${x} 22, 150 14, 150 40`
const OUTX = [50, 150, 250]
const outPath = (x: number) => `M150 0 C 150 18, ${x} 12, ${x} 36`

export function BeforeAfterCard() {
  return (
    <figure className="m-0" aria-label="Illustration: without RE, leads sit in portal inboxes, spreadsheets, notes and personal phones. With RE, every source feeds one routed inbox that drives the call, the cost sheet and the site visit.">
      <div className="relative grid gap-6 md:grid-cols-2">
        <span aria-hidden="true" className="absolute left-1/2 top-1/2 z-20 hidden size-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-[var(--border)] bg-[var(--surface)] text-[11px] font-extrabold text-[var(--foreground-muted)] shadow-md md:grid">VS</span>

        {/* Without RE: the chaos board */}
        <div className="flex flex-col rounded-2xl border border-danger/25 bg-danger-bg/40 p-5">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-danger-bg px-2.5 py-1 text-[12px] font-bold text-danger"><X aria-hidden="true" className="size-3.5" /> Without RE by PX</span>
          <h3 className="mt-3 text-[17px] font-bold">Leads leak across tabs, sheets and phones</h3>
          <div aria-hidden="true" className="relative mt-4 h-64 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-inner">
            <div className="absolute inset-0 opacity-40 [background-image:linear-gradient(var(--border)_1px,transparent_1px),linear-gradient(90deg,var(--border)_1px,transparent_1px)] [background-size:22px_22px]" />
            <div className="mk-float absolute left-3 top-3 z-10 w-56 rounded-xl border border-danger/30 bg-[var(--surface)] p-2.5 shadow-md" style={{ ['--mk-r' as string]: '-2deg' }}>
              <div className="flex items-center justify-between gap-2"><span className="text-[12px] font-bold">Portal inbox</span><span className="rounded-full bg-danger px-2 py-0.5 text-[10px] font-bold text-white">Unread</span></div>
              <p className="mt-1 text-[11px] font-semibold text-danger">No reply for two days</p>
            </div>
            <div className="mk-float absolute right-3 top-8 z-20 w-44 rounded-lg border border-warning/40 bg-warning-bg p-2.5 text-[11px] font-semibold text-warning shadow-md" style={{ ['--mk-r' as string]: '3deg', animationDelay: '0.8s' }}>
              “Did Arjun or Priya call Plot 42?”
            </div>
            <div className="mk-float absolute bottom-14 left-5 z-20 w-60 rounded-xl border border-warning/40 bg-[var(--surface)] p-2.5 shadow-lg" style={{ ['--mk-r' as string]: '1deg', animationDelay: '1.4s' }}>
              <div className="flex items-center justify-between gap-2 text-[11px]"><span className="truncate font-bold">units-final-v19.xlsx</span><span className="shrink-0 rounded bg-danger-bg px-1.5 py-0.5 font-bold text-danger">Conflict</span></div>
              <p className="mt-0.5 text-[11px] text-[var(--foreground-muted)]">Plot 42 promised to two buyers</p>
            </div>
            <div className="mk-float absolute bottom-3 right-3 z-30 flex w-48 items-center justify-between gap-2 rounded-xl border border-success/30 bg-success-bg p-2 text-[11px] shadow-md" style={{ ['--mk-r' as string]: '-2deg', animationDelay: '2s' }}>
              <span className="font-bold text-success">Rep’s own phone</span><span className="font-bold text-danger">No log</span>
            </div>
          </div>
          <ul className="mt-4 space-y-1.5 text-[13px] text-[var(--foreground-muted)]">
            <li className="flex gap-2"><X aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-danger" /> Leads split across portals, ads and personal phones</li>
            <li className="flex gap-2"><X aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-danger" /> Units promised twice from an out-of-date sheet</li>
          </ul>
        </div>

        {/* With RE: the node pipeline */}
        <div className="ceramic flex flex-col rounded-2xl border border-[var(--brand)]/30 p-5">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[var(--brand-light)] px-2.5 py-1 text-[12px] font-bold text-[var(--brand)]"><Check aria-hidden="true" className="size-3.5" /> With RE by PX</span>
          <h3 className="mt-3 text-[17px] font-bold">Every lead, unit and follow-up in one place</h3>
          <div aria-hidden="true" className="mt-4 flex h-64 flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-inner">
            <ul className="flex flex-wrap justify-center gap-1.5">
              {SOURCES.map((s) => <li key={s} className="rounded-lg border border-[var(--border)] bg-[var(--surface-hover)] px-2 py-1 text-[11px] font-semibold">{s}</li>)}
            </ul>
            <svg viewBox="0 0 300 40" className="mx-auto h-auto w-full max-w-[300px]">
              {XS.map((x) => <path key={x} d={inPath(x)} fill="none" stroke="var(--brand)" strokeOpacity="0.55" strokeWidth="1.5" className="mk-flow-line" />)}
              {XS.map((x, i) => <circle key={`d${x}`} r="3" fill="var(--brand)" className="mk-travel" style={{ ['--mk-path' as string]: `path("${inPath(x)}")`, ['--mk-d' as string]: `${i * 0.45}s` }} />)}
            </svg>
            <div className="mx-auto flex w-full max-w-xs items-center justify-between gap-3 rounded-xl border border-[var(--brand)]/40 bg-[var(--brand-light)] px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="grid size-7 place-items-center rounded-md bg-[var(--brand)] text-[11px] font-extrabold text-white">RE</span>
                <div><p className="text-[12px] font-bold leading-tight">One inbox, routed</p><p className="text-[10px] text-[var(--foreground-muted)]">Rules, rotation, follow-up reminders</p></div>
              </div>
              <span className="rounded bg-success-bg px-1.5 py-0.5 text-[10px] font-bold text-success">Live</span>
            </div>
            <svg viewBox="0 0 300 36" className="mx-auto h-auto w-full max-w-[300px]">
              {OUTX.map((x) => <path key={x} d={outPath(x)} fill="none" stroke="var(--brand)" strokeOpacity="0.55" strokeWidth="1.5" className="mk-flow-line" />)}
              {OUTX.map((x, i) => <circle key={`o${x}`} r="3" fill="var(--success)" className="mk-travel" style={{ ['--mk-path' as string]: `path("${outPath(x)}")`, ['--mk-d' as string]: `${1.2 + i * 0.6}s` }} />)}
            </svg>
            <ul className="grid grid-cols-3 gap-2 text-center text-[11px] font-bold">
              {OUT.map((o) => <li key={o} className="rounded-lg border border-[var(--border)] bg-[var(--surface-hover)] px-1 py-1.5">{o}</li>)}
            </ul>
          </div>
          <ul className="mt-4 space-y-1.5 text-[13px] text-[var(--foreground-muted)]">
            <li className="flex gap-2"><Check aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-success" /> Every lead keeps its source and who called it</li>
            <li className="flex gap-2"><Check aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-success" /> Cost sheets come from the live unit, so a held unit is not sold twice</li>
          </ul>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-[11px] text-[var(--foreground-subtle)]">Illustration with sample wording. Sources shown are the ones you connect.</figcaption>
    </figure>
  )
}
