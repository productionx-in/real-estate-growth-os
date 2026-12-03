'use client'
// components/platform/site-content/SiteContentEditor.tsx — Console → Website content → one page. Draft → Preview →
// Publish, and History with Restore. Every field is plain text; links must be a site path or https://. The same rules
// run on the server (lib/site-content/schema.ts) — this screen shows their messages next to the field they are about.
// Read-only roles see everything with the controls disabled.
import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, ExternalLink, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { Badge, Button, Input, Label, Textarea } from '@/components/ui'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toast'
import { cn } from '@/lib/utils/cn'
import { moveItem } from '@/lib/pricing/studio'
import {
  SECTIONS, SEO_DESCRIPTION_MAX, SEO_TITLE_MAX, type CtaT, type GlobalContentT, type ItemT, type PageKey, type Problem,
  type SectionPageContent, type SectionSpec, type SectionT,
} from '@/lib/site-content/schema'
import type { ContentVersion } from '@/lib/dal/site-content'

type Content = SectionPageContent | GlobalContentT
interface Props {
  page: PageKey; initial: Content; draftId: string | null; published: ContentVersion | null; draft: ContentVersion | null
  history: ContentVersion[]; canEdit: boolean
}

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string; problems?: Problem[] }> {
  const res = await fetch('/api/platform/site-content', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const out = res ? await res.json().catch(() => ({})) : {}
  return res?.ok ? { ok: true } : { ok: false, error: out.error ?? 'Could not save. Please try again.', problems: out.problems ?? [] }
}
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—')
const blankItem = (): ItemT => ({ title: '', body: '', href: '', label: '' })

export function SiteContentEditor({ page, initial, draftId, published, draft, history, canEdit }: Props) {
  const router = useRouter()
  const [baseline, setBaseline] = useState(() => JSON.stringify(initial))
  const [content, setContent] = useState<Content>(initial)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<Problem[]>([])
  const [confirmPublish, setConfirmPublish] = useState(false)
  const dirty = JSON.stringify(content) !== baseline
  const errors = useMemo(() => new Map(problems.filter((p) => p.path).map((p) => [p.path, p.message])), [problems])

  async function act(body: Record<string, unknown>, success: string, after?: () => void) {
    setBusy(true); setConfirmPublish(false)
    try {
      const r = await post({ page, ...body })
      if (!r.ok) { setProblems(r.problems?.length ? r.problems : [{ path: '', message: r.error! }]); toast.error(r.error!); return }
      setProblems([]); toast.success(success); after?.(); router.refresh()
    } finally { setBusy(false) }
  }
  const save = () => act({ action: 'saveDraft', content, note }, 'Draft saved. Preview it, then publish.', () => { setBaseline(JSON.stringify(content)); setNote('') })

  return (
    <div className="space-y-5">
      <StatusStrip page={page} published={published} draft={draft} dirty={dirty} />
      {problems.length > 0 && (
        <div role="alert" className="rounded-xl border border-danger/30 bg-danger-bg px-4 py-3 text-[13px] text-danger">
          <p className="font-semibold">Not saved — fix {problems.length === 1 ? 'this' : `these ${problems.length}`} first:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">{problems.map((p, i) => <li key={i}>{p.message}</li>)}</ul>
        </div>
      )}

      <fieldset disabled={!canEdit || busy} className="space-y-4">
        <legend className="sr-only">Page content</legend>
        {page === 'global'
          ? <GlobalEditor value={content as GlobalContentT} onChange={setContent} errors={errors} />
          : <SectionsEditor page={page} value={content as SectionPageContent} onChange={setContent} errors={errors} />}
      </fieldset>

      {canEdit && (
        <div role="region" aria-label="Save and publish" className="sticky bottom-3 z-30 rounded-2xl border border-default bg-surface/95 p-3 shadow-lg backdrop-blur">
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Change note (optional)" placeholder="What changed? (optional, kept in history)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} className="min-w-[12rem] flex-1" disabled={busy} />
            {dirty && <Button variant="ghost" disabled={busy} onClick={() => { setContent(JSON.parse(baseline)); setProblems([]) }}>Undo changes</Button>}
            {!dirty && draftId && <Button variant="ghost" disabled={busy} onClick={() => act({ action: 'discardDraft' }, 'Draft discarded.', () => location.reload())}>Discard draft</Button>}
            <Button variant="secondary" disabled={busy || !dirty} onClick={save}>Save draft</Button>
            <a aria-disabled={dirty || !draftId} href={`/api/platform/site-content/preview?page=${page}`} target="_blank" rel="noopener noreferrer"
              className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-default px-3 text-[13px] font-medium hover:bg-surface-hover', (dirty || !draftId) && 'pointer-events-none opacity-50')}>
              Preview <ExternalLink aria-hidden className="size-3.5" />
            </a>
            {confirmPublish
              ? <Button disabled={busy} onClick={() => act({ action: 'publish', draftId }, 'Published. The website shows it now.')}>Confirm: publish to website</Button>
              : <Button disabled={busy || dirty || !draftId} onClick={() => setConfirmPublish(true)} title={dirty ? 'Save the draft first' : !draftId ? 'Nothing new to publish' : undefined}>Publish</Button>}
          </div>
          {(dirty || confirmPublish) && <p className="mt-2 px-1 text-[12px] text-muted">{dirty ? 'Unsaved changes. Save the draft to preview or publish it.' : 'Visitors will see this draft as soon as you confirm. You can restore the previous version from History at any time.'}</p>}
        </div>
      )}

      <History page={page} history={history} canEdit={canEdit} busy={busy} onRestore={(v) => act({ action: 'rollback', version: v, note: `Restored version ${v}` }, `Version ${v} restored and published.`, () => location.reload())} />
    </div>
  )
}

function StatusStrip({ page, published, draft, dirty }: { page: PageKey; published: ContentVersion | null; draft: ContentVersion | null; dirty: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-default bg-surface-muted px-4 py-3 text-[13px]">
      <span className="inline-flex items-center gap-2"><Badge tone="success">Live</Badge><span className="tabular-nums">{published ? `v${published.version} · ${when(published.publishedAt)}` : 'Built-in copy'}</span></span>
      {draft && <span className="inline-flex items-center gap-2"><Badge tone="warning">Draft</Badge><span className="tabular-nums">saved {when(draft.updatedAt)}{draft.createdBy ? ` by ${draft.createdBy}` : ''}</span></span>}
      {dirty && <Badge tone="info">Unsaved changes</Badge>}
      {draft && !dirty && <a className="ml-auto text-[12px] font-medium text-brand hover:underline" href={`/api/platform/site-content/preview?page=${page}&off=1`}>Leave preview mode</a>}
    </div>
  )
}

// ── Fields ──────────────────────────────────────────────────────────────────────────────────────
function TextField({ label, value, onChange, error, hint, long, max, warnAt, id }: {
  label: string; value: string; onChange: (v: string) => void; error?: string; hint?: string; long?: boolean; max?: number; warnAt?: number; id: string
}) {
  const over = warnAt !== undefined && value.length > warnAt
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        {warnAt !== undefined && <span className={cn('text-[11px] tabular-nums', over ? 'text-warning' : 'text-subtle')} aria-live="polite">{value.length}/{warnAt}{over ? ' · may be cut off in search results' : ''}</span>}
      </div>
      {long
        ? <Textarea id={id} rows={3} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-err` : undefined} />
        : <Input id={id} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-err` : undefined} />}
      {hint && !error && <p className="text-[12px] text-subtle">{hint}</p>}
      {error && <p id={`${id}-err`} role="alert" className="text-[12px] text-danger">{error}</p>}
    </div>
  )
}

function CtaField({ label, value, onChange, errors, path, optional = true }: { label: string; value: CtaT | null; onChange: (v: CtaT | null) => void; errors: Map<string, string>; path: string; optional?: boolean }) {
  const on = value !== null
  return (
    <div className="rounded-xl border border-default p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] font-medium text-foreground">{label}</p>
        {optional && <Switch size="sm" label="Show" checked={on} onChange={(v) => onChange(v ? { label: '', href: '/demo' } : null)} />}
      </div>
      {on && (
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <TextField id={`${path}.label`} label="Button text" value={value.label} max={40} onChange={(l) => onChange({ ...value, label: l })} error={errors.get(`${path}.label`)} />
          <TextField id={`${path}.href`} label="Link" hint="A site path like /demo, or https://…" value={value.href} max={500} onChange={(h) => onChange({ ...value, href: h })} error={errors.get(`${path}.href`)} />
        </div>
      )}
    </div>
  )
}

function ItemsField({ spec, items, onChange, errors, path }: { spec: NonNullable<SectionSpec['items']>; items: ItemT[]; onChange: (v: ItemT[]) => void; errors: Map<string, string>; path: string }) {
  const set = (i: number, patch: Partial<ItemT>) => onChange(items.map((x, n) => (n === i ? { ...x, ...patch } : x)))
  return (
    <div>
      <p className="text-[12px] font-medium text-foreground">{spec.label} <span className="font-normal text-subtle">· {items.length}/{spec.max}</span></p>
      <ol className="mt-2 space-y-2">
        {items.map((it, i) => (
          <li key={i} className="surface-raised rounded-xl border border-default bg-surface p-3">
            <div className="flex items-start gap-2">
              <span className="mt-7 w-5 shrink-0 text-right text-[12px] tabular-nums text-subtle">{i + 1}</span>
              <div className={cn('grid min-w-0 flex-1 gap-3', spec.body ? '' : 'sm:grid-cols-1', spec.href && 'sm:grid-cols-2')}>
                <TextField id={`${path}.${i}.title`} label={spec.title} value={it.title} max={160} onChange={(v) => set(i, { title: v })} error={errors.get(`${path}.${i}.title`)} />
                {spec.href && <TextField id={`${path}.${i}.href`} label={spec.href} value={it.href} max={500} onChange={(v) => set(i, { href: v })} error={errors.get(`${path}.${i}.href`)} />}
                {spec.body && <div className={spec.href ? 'sm:col-span-2' : ''}><TextField id={`${path}.${i}.body`} long label={spec.body} value={it.body} max={1200} onChange={(v) => set(i, { body: v })} error={errors.get(`${path}.${i}.body`)} /></div>}
                {spec.label2 && <TextField id={`${path}.${i}.label`} label={spec.label2} value={it.label} max={60} onChange={(v) => set(i, { label: v })} error={errors.get(`${path}.${i}.label`)} />}
              </div>
              <div className="mt-6 flex shrink-0 flex-col">
                <Button size="sm" variant="ghost" className="h-8 px-1.5" aria-label={`Move item ${i + 1} up`} disabled={i === 0} onClick={() => onChange(moveItem(items, i, -1))}><ArrowUp aria-hidden /></Button>
                <Button size="sm" variant="ghost" className="h-8 px-1.5" aria-label={`Move item ${i + 1} down`} disabled={i === items.length - 1} onClick={() => onChange(moveItem(items, i, 1))}><ArrowDown aria-hidden /></Button>
                <Button size="sm" variant="ghost" className="h-8 px-1.5 text-danger" aria-label={`Remove item ${i + 1}`} disabled={items.length <= (spec.min ?? 0)} onClick={() => onChange(items.filter((_, n) => n !== i))}><Trash2 aria-hidden /></Button>
              </div>
            </div>
          </li>
        ))}
      </ol>
      {items.length < spec.max && <Button size="sm" variant="secondary" className="mt-2" onClick={() => onChange([...items, blankItem()])}><Plus aria-hidden /> Add</Button>}
    </div>
  )
}

const LONG = new Set(['subheadline', 'body'])
const MAX: Record<string, number> = { eyebrow: 80, headline: 160, highlight: 60, subheadline: 400, body: 2000 }

function SectionCard({ spec, value, onChange, errors }: { spec: SectionSpec; value: SectionT; onChange: (v: SectionT) => void; errors: Map<string, string> }) {
  const path = `sections.${spec.key}`
  const set = (patch: Partial<SectionT>) => onChange({ ...value, ...patch })
  return (
    <details open className={cn('group rounded-2xl border border-default bg-surface', !value.visible && 'bg-surface-muted')}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-2 [&::-webkit-details-marker]:hidden">
        <span className="flex-1 text-[15px] font-semibold text-foreground">{spec.label}</span>
        {!value.visible && <Badge>Hidden</Badge>}
        {spec.canHide && <span onClick={(e) => e.stopPropagation()}><Switch size="sm" tone="success" label="Shown on the page" checked={value.visible} onChange={(v) => set({ visible: v })} /></span>}
      </summary>
      <div className="space-y-4 border-t border-default px-4 py-4">
        {spec.hint && <p className="text-[12px] text-muted">{spec.hint}</p>}
        {(['eyebrow', 'headline', 'highlight', 'subheadline', 'body'] as const).filter((k) => spec.fields[k]).map((k) => (
          <TextField key={k} id={`${path}.${k}`} long={LONG.has(k)} label={spec.fields[k]!.label} hint={spec.fields[k]!.hint} max={MAX[k]} value={value[k]} onChange={(v) => set({ [k]: v })} error={errors.get(`${path}.${k}`)} />
        ))}
        {(['cta', 'cta2'] as const).filter((k) => spec.fields[k]).map((k) => (
          <CtaField key={k} label={spec.fields[k]!.label} value={value[k]} onChange={(v) => set({ [k]: v })} errors={errors} path={`${path}.${k}`} />
        ))}
        {spec.items && <ItemsField spec={spec.items} items={value.items} onChange={(items) => set({ items })} errors={errors} path={`${path}.items`} />}
      </div>
    </details>
  )
}

function SeoCard({ value, onChange, errors }: { value: SectionPageContent['seo']; onChange: (v: SectionPageContent['seo']) => void; errors: Map<string, string> }) {
  return (
    <div className="surface-raised space-y-4 rounded-2xl border border-default bg-surface p-4">
      <div>
        <h2 className="text-[15px] font-semibold text-foreground">Search results</h2>
        <p className="text-[12px] text-muted">The title and description Google shows for this page.</p>
      </div>
      <TextField id="seo.title" label="Page title" value={value.title} max={80} warnAt={SEO_TITLE_MAX} onChange={(t) => onChange({ ...value, title: t })} error={errors.get('seo.title')} />
      <TextField id="seo.description" long label="Description" value={value.description} max={200} warnAt={SEO_DESCRIPTION_MAX} onChange={(d) => onChange({ ...value, description: d })} error={errors.get('seo.description')} />
    </div>
  )
}

function SectionsEditor({ page, value, onChange, errors }: { page: Exclude<PageKey, 'global'>; value: SectionPageContent; onChange: (v: Content) => void; errors: Map<string, string> }) {
  return (
    <>
      <SeoCard value={value.seo} onChange={(seo) => onChange({ ...value, seo })} errors={errors} />
      {SECTIONS[page].map((spec) => (
        <SectionCard key={spec.key} spec={spec} value={value.sections[spec.key]} errors={errors}
          onChange={(s) => onChange({ ...value, sections: { ...value.sections, [spec.key]: s } })} />
      ))}
    </>
  )
}

function GlobalEditor({ value, onChange, errors }: { value: GlobalContentT; onChange: (v: Content) => void; errors: Map<string, string> }) {
  const set = (patch: Partial<GlobalContentT>) => onChange({ ...value, ...patch })
  const links = value.footer.links.map((l) => ({ title: l.label, body: '', href: l.href, label: '' }))
  return (
    <>
      <div className={cn('space-y-4 rounded-2xl border border-default p-4', value.announcement.visible ? 'bg-surface' : 'bg-surface-muted')}>
        <div className="flex items-center gap-3">
          <h2 className="flex-1 text-[15px] font-semibold text-foreground">Announcement bar</h2>
          <Switch size="sm" tone="success" label="Shown on every page" checked={value.announcement.visible} onChange={(v) => set({ announcement: { ...value.announcement, visible: v } })} />
        </div>
        <TextField id="announcement.text" label="Text" value={value.announcement.text} max={160} onChange={(t) => set({ announcement: { ...value.announcement, text: t } })} error={errors.get('announcement.text')} />
        <CtaField label="Link" value={value.announcement.cta} onChange={(c) => set({ announcement: { ...value.announcement, cta: c } })} errors={errors} path="announcement.cta" />
      </div>
      <div className="surface-raised space-y-4 rounded-2xl border border-default bg-surface p-4">
        <h2 className="text-[15px] font-semibold text-foreground">Header button</h2>
        <CtaField label="Button in the top bar" optional={false} value={value.headerCta} onChange={(c) => c && set({ headerCta: c })} errors={errors} path="headerCta" />
      </div>
      <div className="surface-raised space-y-4 rounded-2xl border border-default bg-surface p-4">
        <h2 className="text-[15px] font-semibold text-foreground">Footer</h2>
        <TextField id="footer.blurb" long label="About text" value={value.footer.blurb} max={400} onChange={(b) => set({ footer: { ...value.footer, blurb: b } })} error={errors.get('footer.blurb')} />
        <ItemsField spec={{ label: 'Extra links under “Company”', title: 'Link text', href: 'Link', max: 10 }} items={links} errors={new Map([...errors].map(([k, v]) => [k.replace(/^footer\.links\.(\d+)\.label$/, 'footer.links.$1.title'), v]))} path="footer.links"
          onChange={(items) => set({ footer: { ...value.footer, links: items.map((i) => ({ label: i.title, href: i.href })) } })} />
      </div>
      <div className="surface-raised space-y-4 rounded-2xl border border-default bg-surface p-4">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground">Contact links in Rio</h2>
          <p className="text-[12px] text-muted">Leave blank to use the values configured for the deployment.</p>
        </div>
        <TextField id="expertWhatsapp" label="Real-estate expert’s WhatsApp" hint="With country code, e.g. 919876543210" value={value.expertWhatsapp} max={20} onChange={(v) => set({ expertWhatsapp: v })} error={errors.get('expertWhatsapp')} />
        <TextField id="walkthroughUrl" label="Walkthrough booking link" hint="An https:// link to your booking page" value={value.walkthroughUrl} max={500} onChange={(v) => set({ walkthroughUrl: v })} error={errors.get('walkthroughUrl')} />
      </div>
    </>
  )
}

function History({ page, history, canEdit, busy, onRestore }: { page: PageKey; history: ContentVersion[]; canEdit: boolean; busy: boolean; onRestore: (v: number) => void }) {
  const [asking, setAsking] = useState<number | null>(null)
  return (
    <section aria-labelledby={`history-${page}`} className="surface-raised rounded-2xl border border-default bg-surface">
      <h2 id={`history-${page}`} className="border-b border-default px-4 py-3 text-[15px] font-semibold text-foreground">History</h2>
      {history.length === 0 ? <p className="px-4 py-6 text-center text-[13px] text-muted">Nothing published yet — the website shows the built-in copy.</p> : (
        <div className="overflow-x-auto">
          <table className="data-table w-full min-w-[560px] text-[13px]">
            <thead><tr className="text-left text-[12px] text-subtle"><th className="px-4 py-2 font-medium">Version</th><th className="px-4 py-2 font-medium">Published</th><th className="px-4 py-2 font-medium">Note</th><th className="px-4 py-2" /></tr></thead>
            <tbody className="divide-y divide-default">
              {history.map((h) => (
                <tr key={h.id}>
                  <td className="px-4 py-2.5 tabular-nums">v{h.version} {h.status === 'published' && <Badge tone="success" className="ml-1">Live</Badge>}</td>
                  <td className="px-4 py-2.5 tabular-nums text-muted">{when(h.publishedAt)}{h.publishedBy ? ` · ${h.publishedBy}` : ''}</td>
                  <td className="px-4 py-2.5 text-muted">{h.changeNote ?? '—'}</td>
                  <td className="px-4 py-2.5 text-right">
                    {canEdit && h.status !== 'published' && (asking === h.version
                      ? <span className="inline-flex gap-1"><Button size="sm" disabled={busy} onClick={() => onRestore(h.version)}>Restore &amp; publish</Button><Button size="sm" variant="ghost" onClick={() => setAsking(null)}>Cancel</Button></span>
                      : <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(h.version)}><RotateCcw aria-hidden /> Restore</Button>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
