'use client'
// components/leads/SmartLeadImport.tsx — Leads → Import. Any lead sheet in, RE's format out (lib/import/smart.ts):
//   1. Upload  — CSV, TSV, Excel (.xlsx/.xls), a Google Sheets download; pick the tab when there are several.
//   2. Columns — every column is matched to a lead field (saved choice → known title → look of the values), Rio
//                suggests fields for the rest in the background, and the person can change any match.
//   3. Review  — values are cleaned (phones, budgets like "50L–1.2Cr", dates, CRM stages and sources); rows that
//                cannot be imported are listed to fix inline or skip.
//   4. Import  — cleaned leads go to POST /api/leads/import in batches; the column choices are remembered.
// The file is read in the browser; it is never uploaded. Rio sees column titles and repeated values only.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Download, FileSpreadsheet, Loader2, Sparkles, UploadCloud, X } from 'lucide-react'
import { Alert, Badge, Button, Card, Input, Select, StatCard } from '@/components/ui'
import { Table, TableShell, TBody, TD, TH, THead } from '@/components/ui/table'
import {
  ACCEPTED_EXTENSIONS, FIELDS, FIELD_KEYS, applySuggestions, autoMatch, choicesToSave, columnProfiles, columnsForRio,
  prepareRows, readLeadFile, type ColumnMatch, type FieldKey, type MatchedBy, type RowFix, type Sheet,
} from '@/lib/import/smart'
import { CSV_TEMPLATE_CONTENT } from '@/lib/csv/parser'
import { formatBudgetRange } from '@/lib/utils/format'
import { cn } from '@/lib/utils/cn'

interface Props { orgSlug: string; orgId: string; projects: { id: string; name: string }[]; rioAvailable: boolean }
type Step = 'upload' | 'columns' | 'review' | 'done'
type RioState = 'idle' | 'working' | 'done' | 'failed'

const BY_LABEL: Record<MatchedBy, { text: string; tone: 'neutral' | 'brand' | 'success' | 'info' }> = {
  saved: { text: 'Saved', tone: 'success' }, rule: { text: 'Auto', tone: 'neutral' }, shape: { text: 'Guessed', tone: 'neutral' },
  rio: { text: 'Rio', tone: 'brand' }, you: { text: 'You', tone: 'info' },
}
const STEPS: { key: Step; label: string }[] = [{ key: 'upload', label: 'Upload' }, { key: 'columns', label: 'Match columns' }, { key: 'review', label: 'Review & fix' }]
const BATCH = 500
const FIX_PAGE = 50

const examples = (sheet: Sheet, i: number) => {
  const out: string[] = []
  for (const r of sheet.rows) { if (r[i] && !out.includes(r[i])) out.push(r[i]); if (out.length === 2) break }
  return out
}
const shortDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')

export function SmartLeadImport({ orgSlug, orgId, projects, rioAvailable }: Props) {
  const router = useRouter()
  const fileInput = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>('upload')
  const [fileName, setFileName] = useState('')
  const [reading, setReading] = useState(false)
  const [sheets, setSheets] = useState<Sheet[]>([])
  const [sheetIdx, setSheetIdx] = useState(0)
  const [saved, setSaved] = useState<Record<string, FieldKey>>({})
  const [matches, setMatches] = useState<ColumnMatch[]>([])
  const [rio, setRio] = useState<{ state: RioState; asked: number; changed: number }>({ state: 'idle', asked: 0, changed: 0 })
  const [fixes, setFixes] = useState<Record<number, RowFix>>({})
  const [skipped, setSkipped] = useState<Set<number>>(new Set())
  const [fixPage, setFixPage] = useState(1)
  const [projectId, setProjectId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [result, setResult] = useState<{ imported: number; owners: string[]; projects: string[]; skipped: number } | null>(null)
  const rioRun = useRef(0)
  const matchesRef = useRef<ColumnMatch[]>([])
  useEffect(() => { matchesRef.current = matches }, [matches])

  // The workspace's remembered column choices, so a file from the same CRM is matched without asking again.
  useEffect(() => {
    let live = true
    fetch(`/api/leads/import/columns?orgId=${encodeURIComponent(orgId)}`).then((r) => (r.ok ? r.json() : null)).then((d) => { if (live && d?.saved) setSaved(d.saved) }).catch(() => {})
    return () => { live = false }
  }, [orgId])

  const sheet = sheets[sheetIdx]

  function startMatching(s: Sheet) {
    const m = autoMatch(s, saved)
    matchesRef.current = m
    setMatches(m); setFixes({}); setSkipped(new Set()); setFixPage(1)
    const ask = columnsForRio(m)
    const run = ++rioRun.current
    if (!rioAvailable || ask.length === 0) { setRio({ state: 'idle', asked: 0, changed: 0 }); return }
    setRio({ state: 'working', asked: ask.length, changed: 0 })
    fetch('/api/leads/import/suggest', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orgId, headers: s.headers.slice(0, 200), columns: columnProfiles(s, ask.slice(0, 60)) }),
    }).then((r) => (r.ok ? r.json() : Promise.reject(new Error()))).then((d: { suggestions?: { index: number; field: FieldKey }[] }) => {
      if (run !== rioRun.current) return
      const cur = matchesRef.current
      const next = applySuggestions(cur, d.suggestions ?? [])
      setMatches(next)
      setRio({ state: 'done', asked: ask.length, changed: next.filter((x, i) => x.by === 'rio' && cur[i].by !== 'rio').length })
    }).catch(() => { if (run === rioRun.current) setRio({ state: 'failed', asked: ask.length, changed: 0 }) })
  }

  async function onFile(file: File) {
    setError(null); setReading(true)
    try {
      const read = await readLeadFile(file)
      const biggest = read.reduce((b, s, i) => (s.rows.length > read[b].rows.length ? i : b), 0)
      setFileName(file.name); setSheets(read); setSheetIdx(biggest)
      startMatching(read[biggest])
      setStep('columns')
    } catch (e) {
      setError((e as Error).message || 'This file could not be read.')
    } finally {
      setReading(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  function reset() {
    rioRun.current++
    setStep('upload'); setSheets([]); setMatches([]); setFixes({}); setSkipped(new Set()); setResult(null); setError(null); setProgress(null); setFileName('')
  }

  const setField = (i: number, field: FieldKey) => setMatches((cur) => cur.map((m, j) => (j === i ? { field, by: 'you' } : m)))

  const hasName = matches.some((m) => m.field === 'name' || m.field === 'first_name' || m.field === 'last_name')
  const hasPhone = matches.some((m) => m.field === 'phone')
  const duplicates = useMemo(() => {
    const seen = new Map<FieldKey, number>()
    for (const m of matches) if (!['extra', 'ignore', 'notes', 'alt_phone', 'configuration', 'location'].includes(m.field)) seen.set(m.field, (seen.get(m.field) ?? 0) + 1)
    return [...seen.entries()].filter(([, n]) => n > 1).map(([f]) => FIELDS[f].label)
  }, [matches])

  const prepared = useMemo(() => (step === 'review' || step === 'done') && sheet ? prepareRows(sheet, matches, fixes) : [], [step, sheet, matches, fixes])
  const ready = prepared.filter((r) => r.lead && !skipped.has(r.line))
  const needsFix = prepared.filter((r) => !r.lead && !skipped.has(r.line))
  const warned = ready.filter((r) => r.warnings.length > 0).length
  const nameless = needsFix.filter((r) => r.errors.every((e) => e.field === 'name') && r.errors.length > 0)

  function nameFromPhone() {
    setFixes((cur) => {
      const next = { ...cur }
      for (const r of nameless) next[r.line] = { ...next[r.line], name: `Lead ${r.draft.phone.replace(/\D/g, '').slice(-4) || r.line}` }
      return next
    })
  }

  async function runImport() {
    const leads = ready.map((r) => r.lead!)
    if (leads.length === 0) return
    setError(null); setProgress({ done: 0, total: leads.length })
    const owners = new Set<string>(), projectsMissing = new Set<string>()
    let imported = 0
    try {
      for (let i = 0; i < leads.length; i += BATCH) {
        const res = await fetch(`/api/leads/import?orgId=${encodeURIComponent(orgId)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orgId, projectId: projectId || null, leads: leads.slice(i, i + BATCH) }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          setError(`${data.error ?? 'Import failed.'}${imported ? ` ${imported} leads were imported before this batch; rows from ${i + 1} on were not.` : ''}`)
          if (imported) router.refresh()
          return
        }
        imported += data.importedCount ?? 0
        for (const o of data.unmatchedOwners ?? []) owners.add(o)
        for (const p of data.unmatchedProjects ?? []) projectsMissing.add(p)
        setProgress({ done: Math.min(i + BATCH, leads.length), total: leads.length })
      }
      const choices = choicesToSave(sheet, matches)
      if (choices.length) fetch('/api/leads/import/columns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, choices: choices.slice(0, 100) }) }).catch(() => {})
      setResult({ imported, owners: [...owners], projects: [...projectsMissing], skipped: prepared.length - leads.length })
      setStep('done')
      router.refresh()
    } catch {
      setError(`The connection dropped.${imported ? ` ${imported} leads were imported before that.` : ''}`)
    } finally {
      setProgress(null)
    }
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([CSV_TEMPLATE_CONTENT], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a'); a.href = url; a.download = 'leads_import_template.csv'; a.click(); URL.revokeObjectURL(url)
  }

  // ─── Done ──────────────────────────────────────────────────────────────────────────────────────────────────────
  if (step === 'done' && result) {
    return (
      <Card className="mx-auto max-w-xl space-y-4 p-8 text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-success-bg text-success"><CheckCircle2 className="size-6" aria-hidden /></div>
        <h2 className="text-lg font-semibold text-foreground">{result.imported.toLocaleString('en-IN')} leads imported</h2>
        <p className="text-[13px] text-muted">
          Imported leads keep their original date and stage and do not trigger new-lead alerts.
          {result.skipped > 0 && ` ${result.skipped.toLocaleString('en-IN')} rows were skipped.`} Your column choices are saved for next time.
        </p>
        {(result.owners.length > 0 || result.projects.length > 0) && (
          <Alert tone="warning" className="text-left">
            {result.owners.length > 0 && <p><strong className="text-foreground">Salespeople not found in this workspace</strong> (their leads were shared among the team): {result.owners.slice(0, 10).join(', ')}{result.owners.length > 10 ? '…' : ''}</p>}
            {result.projects.length > 0 && <p><strong className="text-foreground">Projects not found</strong> (create them, then reassign): {result.projects.slice(0, 10).join(', ')}{result.projects.length > 10 ? '…' : ''}</p>}
          </Alert>
        )}
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Button variant="secondary" onClick={reset}>Import another file</Button>
          <Button onClick={() => router.push(`/${orgSlug}/leads`)}>Go to leads <ArrowRight aria-hidden /></Button>
        </div>
      </Card>
    )
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <ol aria-label="Import steps" className="flex flex-wrap items-center gap-2 text-[12px]">
        {STEPS.map((s, i) => {
          const at = STEPS.findIndex((x) => x.key === step)
          return (
            <li key={s.key} aria-current={s.key === step ? 'step' : undefined} className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1', s.key === step ? 'bg-brand-light font-medium text-brand' : i < at ? 'text-foreground' : 'text-subtle')}>
              <span className={cn('flex size-5 items-center justify-center rounded-full text-[11px]', i < at ? 'bg-success-bg text-success' : 'bg-surface-hover')}>{i < at ? <CheckCircle2 className="size-3.5" aria-hidden /> : i + 1}</span>
              {s.label}
            </li>
          )
        })}
      </ol>

      {error && <Alert tone="danger">{error}</Alert>}

      {step === 'upload' && (
        <>
          <div
            role="button" tabIndex={0} aria-label="Upload a lead sheet"
            onClick={() => fileInput.current?.click()}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.current?.click() } }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) onFile(f) }}
            className="cursor-pointer rounded-2xl border-2 border-dashed border-strong bg-surface p-10 text-center transition-colors hover:border-brand hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <input ref={fileInput} type="file" className="hidden" accept={[...ACCEPTED_EXTENSIONS, 'text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'].join(',')}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f) }} />
            <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-brand-light text-brand">
              {reading ? <Loader2 className="size-6 animate-spin" aria-hidden /> : <UploadCloud className="size-6" aria-hidden />}
            </div>
            <h2 className="text-[14px] font-medium text-foreground">{reading ? 'Reading your file…' : 'Drop any lead sheet here, or click to choose'}</h2>
            <p className="mx-auto mt-1 max-w-lg text-[12px] text-muted">
              Excel (.xlsx, .xls), CSV or a Google Sheets download — an export from your current CRM, a portal or your own sheet.
              No template needed: columns are matched for you and you can check them before anything is imported.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 text-[12px] text-muted">
            <span>Google Sheets: File → Download → Microsoft Excel (.xlsx). The file stays on this computer; only the cleaned leads are sent.</span>
            <Button variant="ghost" size="sm" onClick={downloadTemplate}><Download aria-hidden /> Blank template</Button>
          </div>
        </>
      )}

      {step !== 'upload' && sheet && (
        <Card className="flex flex-wrap items-center gap-3 p-4">
          <div className="flex size-9 items-center justify-center rounded-lg bg-brand-light text-brand"><FileSpreadsheet className="size-4" aria-hidden /></div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium text-foreground">{fileName}</p>
            <p className="text-[12px] text-muted">{sheet.rows.length.toLocaleString('en-IN')} rows · {sheet.headers.length} columns{sheet.headerRow > 1 ? ` · headings found on row ${sheet.headerRow}` : ''}</p>
          </div>
          {sheets.length > 1 && step === 'columns' && (
            <label className="flex items-center gap-2 text-[12px] text-muted">Tab
              <Select aria-label="Sheet tab to import" value={sheetIdx} onChange={(e) => { const i = Number(e.target.value); setSheetIdx(i); startMatching(sheets[i]) }} className="w-48">
                {sheets.map((s, i) => <option key={s.name} value={i}>{s.name} ({s.rows.length.toLocaleString('en-IN')} rows)</option>)}
              </Select>
            </label>
          )}
          <Button variant="ghost" size="icon" aria-label="Remove file and start again" onClick={reset}><X aria-hidden /></Button>
        </Card>
      )}

      {step === 'columns' && sheet && (
        <>
          <div aria-live="polite" className="min-h-5 text-[12px]">
            {rio.state === 'working' && <span className="inline-flex items-center gap-1.5 text-brand"><Loader2 className="size-3.5 animate-spin" aria-hidden /> Rio is reading {rio.asked} column{rio.asked === 1 ? '' : 's'} it doesn’t recognise yet… you can carry on.</span>}
            {rio.state === 'done' && <span className="inline-flex items-center gap-1.5 text-muted"><Sparkles className="size-3.5 text-brand" aria-hidden /> Rio matched {rio.changed} of {rio.asked} unfamiliar column{rio.asked === 1 ? '' : 's'}{rio.changed < rio.asked ? '; the rest are kept in notes' : ''}. Check the matches below.</span>}
            {rio.state === 'failed' && <span className="text-muted">Rio couldn’t help this time. Unfamiliar columns are kept in notes; change any match below.</span>}
            {rio.state === 'idle' && <span className="text-muted">Check how your columns were matched. Anything not matched is kept in the lead’s notes, so nothing is lost.</span>}
          </div>
          <TableShell>
            <Table className="text-[13px]">
              <THead><tr><TH>Column in your file</TH><TH>Example values</TH><TH className="w-64">Becomes</TH></tr></THead>
              <TBody>
                {sheet.headers.map((h, i) => (
                  <tr key={`${h}-${i}`}>
                    <TD className="font-medium text-foreground">{h}</TD>
                    <TD className="max-w-xs text-muted"><span className="line-clamp-2 break-words">{examples(sheet, i).join(' · ') || <em className="text-subtle">empty</em>}</span></TD>
                    <TD>
                      <div className="flex items-center gap-2">
                        <Select aria-label={`Lead field for column “${h}”`} value={matches[i]?.field ?? 'extra'} onChange={(e) => setField(i, e.target.value as FieldKey)} className="min-w-0 flex-1">
                          {FIELD_KEYS.map((k) => <option key={k} value={k}>{FIELDS[k].label}</option>)}
                        </Select>
                        {matches[i] && <Badge tone={BY_LABEL[matches[i].by].tone}>{BY_LABEL[matches[i].by].text}</Badge>}
                      </div>
                    </TD>
                  </tr>
                ))}
              </TBody>
            </Table>
          </TableShell>
          {(!hasName || !hasPhone) && <Alert tone="warning" title="Pick the name and phone columns">Every lead needs a name and a phone number. Choose which columns hold them.</Alert>}
          {duplicates.length > 0 && <Alert tone="info">More than one column is set to {duplicates.join(', ')}. For each row the first filled one is used.</Alert>}
          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="secondary" onClick={reset}><ArrowLeft aria-hidden /> Choose another file</Button>
            <Button disabled={!hasName || !hasPhone} onClick={() => { setStep('review'); setFixPage(1) }}>Clean and review <ArrowRight aria-hidden /></Button>
          </div>
        </>
      )}

      {step === 'review' && sheet && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label="Ready to import" value={ready.length.toLocaleString('en-IN')} tone="good" />
            <StatCard label="Need a fix" value={needsFix.length.toLocaleString('en-IN')} tone={needsFix.length ? 'bad' : 'neutral'} />
            <StatCard label="Skipped" value={skipped.size.toLocaleString('en-IN')} />
            <StatCard label="Cleaned with a note" value={warned.toLocaleString('en-IN')} hint="e.g. a date that couldn’t be read" />
          </div>

          {needsFix.length > 0 && (
            <section aria-labelledby="fix-heading" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="fix-heading" className="text-[14px] font-semibold text-foreground">Rows that need a fix</h2>
                <div className="flex flex-wrap gap-2">
                  {nameless.length > 0 && <Button size="sm" variant="secondary" onClick={nameFromPhone}>Name {nameless.length} lead{nameless.length === 1 ? '' : 's'} without a name “Lead ····1234”</Button>}
                  <Button size="sm" variant="ghost" onClick={() => setSkipped((cur) => new Set([...cur, ...needsFix.map((r) => r.line)]))}>Skip all {needsFix.length}</Button>
                </div>
              </div>
              <TableShell>
                <Table className="text-[13px]">
                  <THead><tr><TH className="w-14">Row</TH><TH>Name</TH><TH>Phone</TH><TH>E-mail</TH><TH>What’s wrong</TH><TH className="w-16"><span className="sr-only">Skip</span></TH></tr></THead>
                  <TBody>
                    {needsFix.slice(0, fixPage * FIX_PAGE).map((r) => (
                      <FixRow key={r.line} line={r.line} draft={r.draft} errors={r.errors}
                        onFix={(f) => setFixes((cur) => ({ ...cur, [r.line]: { ...cur[r.line], ...f } }))}
                        onSkip={() => setSkipped((cur) => new Set(cur).add(r.line))} />
                    ))}
                  </TBody>
                </Table>
              </TableShell>
              {needsFix.length > fixPage * FIX_PAGE && <Button variant="ghost" size="sm" onClick={() => setFixPage((p) => p + 1)}>Show {Math.min(FIX_PAGE, needsFix.length - fixPage * FIX_PAGE)} more</Button>}
            </section>
          )}
          {skipped.size > 0 && <Button variant="link" size="sm" onClick={() => setSkipped(new Set())}>Bring back the {skipped.size} skipped row{skipped.size === 1 ? '' : 's'}</Button>}

          <section aria-labelledby="preview-heading" className="space-y-3">
            <h2 id="preview-heading" className="text-[14px] font-semibold text-foreground">How your leads will look <span className="font-normal text-muted">(first {Math.min(10, ready.length)} of {ready.length.toLocaleString('en-IN')})</span></h2>
            <TableShell>
              <Table className="text-[13px]">
                <THead><tr><TH>Name</TH><TH>Phone</TH><TH>Source</TH><TH>Stage</TH><TH>Budget</TH><TH>Enquiry date</TH><TH>Salesperson</TH></tr></THead>
                <TBody>
                  {ready.slice(0, 10).map((r) => (
                    <tr key={r.line} title={r.warnings.join(' · ') || undefined}>
                      <TD className="font-medium text-foreground">{r.lead!.name}{r.warnings.length > 0 && <AlertCircle className="ml-1 inline size-3.5 text-warning" aria-label={r.warnings.join('; ')} />}</TD>
                      <TD className="num text-muted">{r.lead!.phone}</TD>
                      <TD className="text-muted">{r.lead!.source.replace(/_/g, ' ')}</TD>
                      <TD className="text-muted">{r.lead!.status.replace(/_/g, ' ')}</TD>
                      <TD className="num text-muted">{r.lead!.budget_min || r.lead!.budget_max ? formatBudgetRange(r.lead!.budget_min ?? null, r.lead!.budget_max ?? null) : '—'}</TD>
                      <TD className="text-muted">{shortDate(r.lead!.created_at)}</TD>
                      <TD className="text-muted">{r.lead!.owner || '—'}</TD>
                    </tr>
                  ))}
                  {ready.length === 0 && <tr><TD colSpan={7} className="py-8 text-center text-muted">No rows are ready yet. Fix or skip the rows above.</TD></tr>}
                </TBody>
              </Table>
            </TableShell>
          </section>

          <Card className="flex flex-wrap items-center gap-3 p-4">
            <label htmlFor="importProject" className="text-[13px] font-medium text-foreground">Project for leads without one</label>
            <Select id="importProject" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="max-w-xs flex-1">
              <option value="">No project</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Card>

          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="secondary" disabled={!!progress} onClick={() => setStep('columns')}><ArrowLeft aria-hidden /> Back to columns</Button>
            <Button loading={!!progress} disabled={ready.length === 0 || !!progress} onClick={runImport}>
              {progress ? `Importing ${progress.done.toLocaleString('en-IN')} of ${progress.total.toLocaleString('en-IN')}…` : `Import ${ready.length.toLocaleString('en-IN')} lead${ready.length === 1 ? '' : 's'}`}
            </Button>
          </div>
          {needsFix.length > 0 && ready.length > 0 && <p className="text-right text-[12px] text-muted">Rows that still need a fix are not imported.</p>}
        </>
      )}
    </div>
  )
}

/** One row to fix. Edits apply when the field loses focus, so a large sheet is not re-cleaned on every key press. */
function FixRow({ line, draft, errors, onFix, onSkip }: {
  line: number; draft: { name: string; phone: string; email: string }; errors: { field: string; message: string }[]
  onFix: (f: RowFix) => void; onSkip: () => void
}) {
  const [v, setV] = useState(draft)
  const bad = (f: string) => errors.some((e) => e.field === f)
  const input = (f: 'name' | 'phone' | 'email', label: string, type = 'text') => (
    <Input aria-label={`${label}, row ${line}`} aria-invalid={bad(f) || undefined} type={type} value={v[f]}
      onChange={(e) => setV({ ...v, [f]: e.target.value })}
      onBlur={() => { if (v[f] !== draft[f]) onFix({ [f]: v[f] }) }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      className={cn('h-8 min-w-32 text-[12px]', bad(f) && 'border-danger')} />
  )
  return (
    <tr>
      <TD className="num text-subtle">{line}</TD>
      <TD>{input('name', 'Name')}</TD>
      <TD>{input('phone', 'Phone', 'tel')}</TD>
      <TD>{input('email', 'E-mail', 'email')}</TD>
      <TD className="text-[12px] text-danger">{errors.map((e) => e.message).join(' · ')}</TD>
      <TD><Button size="sm" variant="ghost" onClick={onSkip}>Skip</Button></TD>
    </tr>
  )
}
