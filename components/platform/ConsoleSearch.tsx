'use client'
// components/platform/ConsoleSearch.tsx — ⌘K / Ctrl+K search in the console: workspaces, support cases and accounts
// (GET /api/platform/search, which applies the staff member's role). Esc closes.
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Building2, LifeBuoy, Search, UserRound } from 'lucide-react'
import { ModalShell } from '@/components/ui/modal-shell'
import { Input } from '@/components/ui'
import { cn } from '@/lib/utils/cn'

type Hit = { kind: 'workspace' | 'case' | 'person'; label: string; hint: string; href: string }
const ICON = { workspace: Building2, case: LifeBuoy, person: UserRound }

export function ConsoleSearch() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const [active, setActive] = useState(0)
  const seq = useRef(0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((v) => !v) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    if (!open) { setQ(''); setHits([]); return }
    const id = ++seq.current
    const t = setTimeout(async () => {
      if (q.trim().length < 2) { setHits([]); return }
      const res = await fetch(`/api/platform/search?q=${encodeURIComponent(q)}`).catch(() => null)
      const data = res?.ok ? await res.json() : { hits: [] }
      if (id === seq.current) { setHits(data.hits ?? []); setActive(0) }
    }, 180)
    return () => clearTimeout(t)
  }, [q, open])

  const go = (h?: Hit) => { if (!h) return; setOpen(false); router.push(h.href) }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Search the console"
        className="hidden min-h-9 items-center gap-2 rounded-lg border border-default px-3 text-[13px] text-muted hover:bg-surface-hover sm:inline-flex">
        <Search className="size-4" aria-hidden="true" /> Search <kbd className="rounded border border-default px-1 text-[11px]">⌘K</kbd>
      </button>
      <button type="button" onClick={() => setOpen(true)} aria-label="Search the console" className="grid size-11 place-items-center rounded-lg text-muted hover:bg-surface-hover sm:hidden">
        <Search className="size-5" aria-hidden="true" />
      </button>
      {open && (
        <ModalShell onClose={() => setOpen(false)} label="Search the console" size="md">
          <div className="p-3">
            <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Workspace, support case, or someone’s e-mail"
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)) }
                if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
                if (e.key === 'Enter') { e.preventDefault(); go(hits[active]) }
              }}
              className="h-12 text-[15px]" aria-label="Search" />
            <ul className="mt-2 max-h-80 overflow-y-auto" role="listbox">
              {q.trim().length >= 2 && hits.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-muted">Nothing found.</li>}
              {hits.map((h, i) => {
                const Icon = ICON[h.kind]
                return (
                  <li key={h.href} role="option" aria-selected={i === active}>
                    <button type="button" onClick={() => go(h)} onMouseEnter={() => setActive(i)}
                      className={cn('flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left', i === active ? 'bg-surface-hover' : '')}>
                      <Icon className="size-4 shrink-0 text-muted" aria-hidden="true" />
                      <span className="min-w-0"><span className="block truncate text-[14px] font-medium">{h.label}</span><span className="block truncate text-[12px] text-muted">{h.hint}</span></span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        </ModalShell>
      )}
    </>
  )
}
