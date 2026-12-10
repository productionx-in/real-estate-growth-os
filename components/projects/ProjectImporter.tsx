'use client'
// components/projects/ProjectImporter.tsx — Import inventory (docs/product/PROJECT_IMPORT.md).
//   1. Upload  — CSV/XLSX (≤15 MB, ≤5,000 rows) is read straight away (no AI): the file goes to a private hand-over
//                area with a one-time URL; the server reads it, deletes it and returns a draft.
//                PDF (≤10 MB, ≤10 pages) or PNG/JPG (≤10 MB) is sent to Production X as a setup request instead —
//                nothing is read by AI from here. When their draft is ready it opens in the same review screen.
//   2. Review  — create a new project or add to an existing one; edit the project card (amber = check this) and the
//                unit table (inline edit, add/delete rows, duplicates in red). Sheets: re-match columns and map
//                unrecognised facing / status words. Nothing is saved until Confirm.
//   3. Done    — everything was saved in one transaction; Undo is available for 7 days (until a unit is held,
//                booked or linked to a lead).
import { HintLine } from '@/components/ui'
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ArrowLeft, CheckCircle2, Clock, FileText, Loader2, Plus, RotateCcw, Send, Sparkles, Trash2, UploadCloud, X } from 'lucide-react'
import { Alert, Badge, Button, Card, Field, Input, Select, Textarea } from '@/components/ui'
import { Table, TableShell, TBody, TD, TH, THead } from '@/components/ui/table'
import { createClient } from '@/lib/supabase/client'
import {
  AREA_LABEL, AREA_UNITS, AUTHORITIES, FACINGS, KIND_LABEL, PROJECT_KINDS, UNIT_STATUSES, emptyUnit, reviewDraft,
  type Draft, type DraftProject, type DraftUnit, type ProjectKind,
} from '@/lib/import/project-draft'
import { draftFromSheet, UNIT_FIELDS, UNIT_FIELD_LABEL, noLearned, type Learned, type UnitField } from '@/lib/import/project-local'
import { IMPORT_LIMITS, KIND_NAME, type ImportFileKind } from '@/lib/import/project-files'
import { cn } from '@/lib/utils/cn'

interface Limit { used: number; max: number | null }
type RequestStatus = 'pending_review' | 'processing' | 'ready_for_client' | 'imported' | 'rejected' | 'cancelled'
export interface RequestRow {
  id: string; projectId: string | null; fileName: string; fileKind: 'pdf' | 'png' | 'jpeg'; status: RequestStatus
  note: string | null; staffMessage: string | null; createdAt: string
}
export interface RequestDraft { id: string; projectId: string | null; fileName: string; fileKind: 'pdf' | 'png' | 'jpeg'; staffMessage: string | null; draft: Draft }
interface Props {
  orgSlug: string
  orgId: string
  projects: { id: string; name: string; kind: ProjectKind }[]
  initialProjectId: string | null
  limits: { projects: Limit; units: Limit }
  requests: RequestRow[]
  /** A draft Production X prepared from one of this workspace's setup requests, opened for review. */
  requestDraft: RequestDraft | null
}
interface Extracted {
  kind: ImportFileKind; sha256: string; cached: boolean; provider: string | null
  sheet: { name: string; headers: string[]; rows: string[][] } | null
  fields: (UnitField | null)[] | null
  unknown: { facing: string[]; status: string[] }
  learned?: Learned
}
interface Saved { batch_id: string; project_id: string; created_project: boolean; unit_count: number }

const ACCEPT = '.pdf,.png,.jpg,.jpeg,.csv,.xlsx,application/pdf,image/png,image/jpeg,text/csv'
const isSheet = (name: string) => /\.(csv|xlsx|txt)$/i.test(name)
const REQUEST_LABEL: Record<RequestStatus, string> = {
  pending_review: 'Waiting for Production X', processing: 'Being prepared', ready_for_client: 'Ready for your review',
  imported: 'Imported', rejected: 'Returned', cancelled: 'Cancelled',
}
const REQUEST_TONE: Record<RequestStatus, 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info'> = {
  pending_review: 'info', processing: 'info', ready_for_client: 'brand', imported: 'success', rejected: 'warning', cancelled: 'neutral',
}
const day = (iso: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(iso))
const PAGE = 50
const STATUS_LABEL: Record<DraftUnit['status'], string> = { available: 'Available', on_hold: 'On hold', booked: 'Booked', sold: 'Sold', blocked: 'Blocked' }
const inr = (n: number | null) => (n == null ? '' : String(n))
const numOrNull = (s: string) => { const t = s.replace(/[,\s₹]/g, ''); if (!t) return null; const n = Number(t); return Number.isFinite(n) && n >= 0 ? n : null }
const textOrNull = (s: string) => (s.trim() ? s : null)

export function ProjectImporter({ orgSlug, orgId, projects, initialProjectId, limits, requests, requestDraft }: Props) {
  const router = useRouter()
  const fileInput = useRef<HTMLInputElement>(null)
  // Kept for this mount: once confirmed, the request closes and the page no longer sends its draft.
  const [rd] = useState(requestDraft)
  const [phase, setPhase] = useState<'upload' | 'reading' | 'request' | 'sending' | 'review' | 'saving' | 'done'>(rd ? 'review' : 'upload')
  const [fileName, setFileName] = useState(rd?.fileName ?? '')
  const [error, setError] = useState<{ text: string; code?: string } | null>(null)
  const [ex, setEx] = useState<Extracted | null>(rd ? { kind: rd.fileKind, sha256: '', cached: false, provider: null, sheet: null, fields: null, unknown: { facing: [], status: [] } } : null)
  const [draft, setDraft] = useState<Draft | null>(rd?.draft ?? null)
  const [mode, setMode] = useState<'new' | 'existing'>(rd ? (rd.projectId ? 'existing' : 'new') : initialProjectId ? 'existing' : 'new')
  const [projectId, setProjectId] = useState(rd ? rd.projectId ?? '' : initialProjectId ?? '')
  const [pending, setPending] = useState<File | null>(null)
  const [requestProject, setRequestProject] = useState(initialProjectId ?? '')
  const [requestNote, setRequestNote] = useState('')
  const [sent, setSent] = useState(false)
  const [busyRequest, setBusyRequest] = useState<string | null>(null)
  const [changes, setChanges] = useState<{ open: boolean; note: string; error?: string }>({ open: false, note: '' })
  const [codesFor, setCodesFor] = useState<{ id: string; codes: string[] }>({ id: '', codes: [] })
  const [fields, setFields] = useState<(UnitField | null)[]>([])
  const [changedColumns, setChangedColumns] = useState<Record<string, string>>({})
  const [facingMap, setFacingMap] = useState<Record<string, string>>({})
  const [statusMap, setStatusMap] = useState<Record<string, string>>({})
  const [page, setPage] = useState(1)
  const [onlyIssues, setOnlyIssues] = useState(false)
  const [saved, setSaved] = useState<Saved | null>(null)
  const [undo, setUndo] = useState<{ state: 'idle' | 'working' | 'done'; error?: string }>({ state: 'idle' })

  // Unit numbers already in the chosen project, for duplicate warnings.
  useEffect(() => {
    if (mode !== 'existing' || !projectId) return
    let live = true
    fetch(`/api/projects/import/units?projectId=${encodeURIComponent(projectId)}`).then((r) => (r.ok ? r.json() : { codes: [] }))
      .then((d) => { if (live) setCodesFor({ id: projectId, codes: d.codes ?? [] }) }).catch(() => {})
    return () => { live = false }
  }, [mode, projectId])
  const existingCodes = useMemo(() => (mode === 'existing' && codesFor.id === projectId ? codesFor.codes : []), [mode, projectId, codesFor])

  const target = projects.find((p) => p.id === projectId) ?? null
  const kind: ProjectKind = (mode === 'existing' ? target?.kind : draft?.project.kind) ?? 'mixed'
  const review = useMemo(() => (draft ? reviewDraft(draft, { mode, existingCodes }) : null), [draft, mode, existingCodes])

  // The file goes to the private hand-over area with a one-time URL (request bodies are capped on the host).
  async function upload(file: File): Promise<string> {
    const start = await fetch('/api/projects/import/extract', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, action: 'start' }) })
    const ticket = await start.json()
    if (!start.ok) throw new Error(ticket.error ?? 'The upload could not be started.')
    const { error: upErr } = await createClient().storage.from('project-import-tmp').uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: 'application/octet-stream' })
    if (upErr) throw new Error('The file could not be uploaded. Check your connection and try again.')
    return ticket.path as string
  }

  // A sheet is read now; a PDF or picture goes to Production X as a setup request.
  function choose(file: File) {
    setError(null); setSent(false); setSaved(null); setUndo({ state: 'idle' })
    const cap = isSheet(file.name) ? IMPORT_LIMITS.sheetBytes : file.type.startsWith('image/') ? IMPORT_LIMITS.imageBytes : IMPORT_LIMITS.pdfBytes
    if (file.size > cap) { setError({ text: `This file is ${Math.round(file.size / 1048576)} MB; the limit is ${Math.round(cap / 1048576)} MB.${/\.pdf$/i.test(file.name) ? ' Upload just the price-sheet or layout pages.' : ''}` }); return }
    if (isSheet(file.name)) { void read(file); return }
    setPending(file); setFileName(file.name); setPhase('request')
  }

  async function sendRequest() {
    if (!pending) return
    setPhase('sending'); setError(null)
    try {
      const path = await upload(pending)
      const res = await fetch('/api/projects/import/requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, path, fileName: pending.name, projectId: requestProject || null, note: requestNote.trim() || null }) })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setError({ text: d.error ?? 'The request could not be sent.' }); setPhase('request'); return }
      setPending(null); setRequestNote(''); setSent(true); setPhase('upload'); if (fileInput.current) fileInput.current.value = ''
      router.refresh()
    } catch (e) { setError({ text: (e as Error).message || 'Something went wrong. Please try again.' }); setPhase('request') }
  }

  async function requestAction(id: string, action: 'cancel' | 'changes', note?: string): Promise<string | null> {
    setBusyRequest(id)
    try {
      const res = await fetch(`/api/projects/import/requests/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, action, note: note ?? null }) })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) return d.error ?? 'Could not update the request.'
      router.refresh(); return null
    } catch { return 'Network error. Please try again.' } finally { setBusyRequest(null) }
  }

  async function read(file: File) {
    setError(null); setFileName(file.name); setPhase('reading'); setSaved(null); setUndo({ state: 'idle' })
    try {
      const path = await upload(file)
      const res = await fetch('/api/projects/import/extract', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, action: 'read', path, fileName: file.name }) })
      const d = await res.json()
      if (!res.ok) { setError({ text: d.error ?? 'This sheet could not be read.', code: d.code }); setPhase('upload'); return }
      setEx(d); setDraft(d.draft); setFields(d.fields ?? []); setChangedColumns({}); setFacingMap({}); setStatusMap({}); setPage(1); setOnlyIssues(false)
      if (!initialProjectId) setMode('new')
      setPhase('review')
    } catch (e) {
      setError({ text: (e as Error).message || 'Something went wrong. Please try again.' }); setPhase('upload')
    }
  }

  // Sheets: re-read the rows with the person's column matches and word mappings (project edits are kept).
  function rematch(next: (UnitField | null)[], fMap = facingMap, sMap = statusMap) {
    if (!ex?.sheet || !draft) return
    const base = ex.learned ?? noLearned()
    const learned: Learned = { ...base, facing: { ...base.facing, ...keyed(fMap) }, status: { ...base.status, ...keyed(sMap) } }
    const r = draftFromSheet({ ...ex.sheet, headerRow: 0 }, learned, next)
    setDraft({ ...draft, units: r.draft.units }); setFields(next); setPage(1)
  }
  const keyed = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).filter(([, v]) => v).map(([k, v]) => [k.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), v]))

  const setProject = (patch: Partial<DraftProject>) => draft && setDraft({ ...draft, project: { ...draft.project, ...patch, unsure: draft.project.unsure.filter((f) => !(f in patch)) } })
  const setUnit = (i: number, patch: Partial<DraftUnit>) => draft && setDraft({ ...draft, units: draft.units.map((u, j) => (j === i ? { ...u, ...patch, unsure: false } : u)) })
  const removeUnit = (i: number) => draft && setDraft({ ...draft, units: draft.units.filter((_, j) => j !== i) })
  const addUnit = () => { if (!draft) return; const u = emptyUnit(); u.areaUnit = draft.project.baseRateUnit; setDraft({ ...draft, units: [...draft.units, u] }); setOnlyIssues(false); setPage(Math.ceil((draft.units.length + 1) / PAGE)) }

  const overProjects = mode === 'new' && limits.projects.max != null && limits.projects.used + 1 > limits.projects.max
  const overUnits = !!draft && limits.units.max != null && limits.units.used + draft.units.length > limits.units.max
  const canConfirm = !!draft && !!review && review.blocking.length === 0 && (mode === 'new' || !!projectId) && !overProjects && !overUnits

  async function confirm() {
    if (!draft || !ex || !canConfirm) return
    setPhase('saving'); setError(null)
    const learnFacing = Object.fromEntries(Object.entries(facingMap).filter(([, v]) => v))
    const learnStatus = Object.fromEntries(Object.entries(statusMap).filter(([, v]) => v))
    const body = {
      orgId, mode, projectId: mode === 'existing' ? projectId : null, fileKind: ex.kind, fileSha256: ex.sha256 || null, requestId: rd?.id ?? null,
      draft: { ...draft, units: draft.units.map((u) => ({ ...u, code: u.code.trim() })) },
      columns: Object.keys(changedColumns).length ? changedColumns : undefined,
      learn: { facing: learnFacing, status: learnStatus },
    }
    try {
      const res = await fetch('/api/projects/import/commit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await res.json()
      if (!res.ok) { setError({ text: d.error ?? 'The import could not be saved.', code: d.code }); setPhase('review'); return }
      setSaved(d); setPhase('done'); router.refresh()
    } catch { setError({ text: 'The import could not be saved. Nothing was changed — please try again.' }); setPhase('review') }
  }

  async function undoImport() {
    if (!saved) return
    setUndo({ state: 'working' })
    const res = await fetch(`/api/projects/import/${saved.batch_id}/undo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId }) }).catch(() => null)
    const d = res ? await res.json().catch(() => ({})) : {}
    if (!res?.ok) { setUndo({ state: 'idle', error: d.error ?? 'The import could not be undone.' }); return }
    setUndo({ state: 'done' }); router.refresh()
  }

  function reset() {
    if (rd) { router.push(`/${orgSlug}/projects/import`); return }
    setPhase('upload'); setEx(null); setDraft(null); setError(null); setSaved(null); setUndo({ state: 'idle' }); setPending(null); if (fileInput.current) fileInput.current.value = ''
  }

  // ── Upload / send a setup request ────────────────────────────────────────────────────────────────────────
  if (phase === 'upload' || phase === 'reading' || phase === 'request' || phase === 'sending') {
    const open = requests.filter((r) => r.status === 'pending_review' || r.status === 'processing' || r.status === 'ready_for_client')
    const busyProjects = new Set(open.map((r) => r.projectId).filter(Boolean))
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        {sent && <Alert tone="success" title="Sent to Production X">We’ll prepare the project and units from your file and let you know here when the draft is ready for your review. Nothing is added to your inventory until you confirm.</Alert>}
        {error && (
          <Alert tone={error.code === 'pages' || error.code === 'limit' ? 'warning' : 'danger'} title={phase === 'request' ? 'Not sent' : 'Couldn’t read this file'}>
            <p>{error.text}</p>
          </Alert>
        )}
        {phase === 'request' || phase === 'sending' ? (
          <Card className="space-y-4 p-4">
            <div className="flex items-start gap-3">
              <FileText className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden />
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold">Send {fileName} for setup</h2>
                <HintLine className="text-[13px] text-muted">Production X turns brochures, rate cards and layout pictures into a project and its units. You review and confirm the draft here before anything is saved — usually within one working day.</HintLine>
              </div>
            </div>
            <Field label="Which project is it for?">
              <Select value={requestProject} onChange={(e) => setRequestProject(e.target.value)} disabled={phase === 'sending'}>
                <option value="">A new project</option>
                {projects.map((x) => <option key={x.id} value={x.id} disabled={busyProjects.has(x.id)}>{x.name}{busyProjects.has(x.id) ? ' — request in progress' : ''}</option>)}
              </Select>
            </Field>
            <Field label="Anything we should know? (optional)" hint="For example: “only phase 2”, or “plots 1–40 are sold”.">
              <Textarea value={requestNote} maxLength={1000} rows={3} onChange={(e) => setRequestNote(e.target.value)} disabled={phase === 'sending'} />
            </Field>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={() => { setPending(null); setPhase('upload'); setError(null); if (fileInput.current) fileInput.current.value = '' }} disabled={phase === 'sending'}>Choose another file</Button>
              <Button onClick={sendRequest} disabled={phase === 'sending'}>{phase === 'sending' ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Send to Production X</Button>
            </div>
          </Card>
        ) : (
          <Card className="p-0">
            <button
              type="button"
              disabled={phase === 'reading'}
              onClick={() => fileInput.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) choose(f) }}
              className="flex w-full cursor-pointer flex-col items-center gap-3 rounded-xl border-2 border-dashed border-default px-6 py-12 text-center hover:border-brand/60 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-wait"
            >
              {phase === 'reading' ? <Loader2 className="size-8 animate-spin text-brand" aria-hidden /> : <UploadCloud className="size-8 text-brand" aria-hidden />}
              <span className="text-[15px] font-semibold text-foreground">{phase === 'reading' ? `Reading ${fileName}…` : 'Choose a file or drop it here'}</span>
              <span className="max-w-md text-[13px] text-muted">
                {phase === 'reading' ? 'This takes a few seconds.' : 'A CSV or Excel price list is read straight away. A PDF brochure or rate card (up to 10 pages) or a layout / price-sheet picture (PNG/JPG) is sent to Production X to set up for you.'}
              </span>
            </button>
          </Card>
        )}
        <input ref={fileInput} type="file" accept={ACCEPT} className="sr-only" aria-label="Choose a file to import" onChange={(e) => { const f = e.target.files?.[0]; if (f) choose(f) }} />
        {phase !== 'request' && phase !== 'sending' && (
          <ul className="grid gap-2 text-[13px] text-muted sm:grid-cols-3">
            <li className="rounded-lg bg-surface-muted p-3"><strong className="block text-foreground">Nothing is saved yet</strong>You review and edit every value before confirming.</li>
            <li className="rounded-lg bg-surface-muted p-3"><strong className="block text-foreground">Sheets aren’t kept</strong>They are read once and deleted straight away.</li>
            <li className="rounded-lg bg-surface-muted p-3"><strong className="block text-foreground">Undo for 7 days</strong>Until a unit is held, booked or linked to a lead.</li>
          </ul>
        )}
        {requests.length > 0 && (
          <Card className="space-y-2 p-4">
            <h2 className="text-[14px] font-semibold">Setup requests</h2>
            <ul className="divide-y divide-default">
              {requests.map((r) => {
                const project = r.projectId ? projects.find((x) => x.id === r.projectId)?.name ?? 'A project' : 'New project'
                const isOpen = r.status === 'pending_review' || r.status === 'processing' || r.status === 'ready_for_client'
                return (
                  <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
                    <div className="min-w-0 space-y-0.5">
                      <p className="truncate text-[13px] font-medium text-foreground">{r.fileName}</p>
                      <p className="text-[12px] text-muted">{project} · sent {day(r.createdAt)}</p>
                      {r.staffMessage && (r.status === 'ready_for_client' || r.status === 'rejected') && <p className="text-[12px] text-muted">Production X: {r.staffMessage}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={REQUEST_TONE[r.status]}>{r.status === 'ready_for_client' ? <CheckCircle2 className="size-3" aria-hidden /> : isOpen ? <Clock className="size-3" aria-hidden /> : null}{REQUEST_LABEL[r.status]}</Badge>
                      {r.status === 'ready_for_client' && <Button asChild size="sm"><Link href={`/${orgSlug}/projects/import?request=${r.id}`}>Review draft</Link></Button>}
                      {isOpen && (
                        <Button variant="ghost" size="sm" disabled={busyRequest === r.id} aria-label={`Cancel the request for ${r.fileName}`}
                          onClick={async () => { const e = await requestAction(r.id, 'cancel'); if (e) setError({ text: e }) }}>
                          {busyRequest === r.id ? <Loader2 className="animate-spin" aria-hidden /> : <X aria-hidden />} Cancel
                        </Button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </Card>
        )}
      </div>
    )
  }

  // ── Done ──────────────────────────────────────────────────────────────────────────────────────────────────
  if (phase === 'done' && saved) {
    return (
      <Card className="mx-auto max-w-xl space-y-4 p-6 text-center">
        {undo.state === 'done' ? (
          <>
            <RotateCcw className="mx-auto size-10 text-muted" aria-hidden />
            <h2 className="text-[17px] font-semibold">Import undone</h2>
            <p className="text-[13px] text-muted">The {saved.unit_count.toLocaleString('en-IN')} units{saved.created_project ? ' and the project' : ''} were removed.</p>
            <Button onClick={reset}>Import another file</Button>
          </>
        ) : (
          <>
            <CheckCircle2 className="mx-auto size-10 text-success" aria-hidden />
            <h2 className="text-[17px] font-semibold">{saved.unit_count.toLocaleString('en-IN')} units imported{saved.created_project ? ' into a new project' : ''}</h2>
            <p className="text-[13px] text-muted">Saved in one step and recorded in the audit log. You can undo this for 7 days, until a unit is held, booked or linked to a lead.</p>
            {undo.error && <Alert tone="danger">{undo.error}</Alert>}
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild><Link href={`/${orgSlug}/projects/${saved.project_id}`}>Open the project</Link></Button>
              <Button variant="secondary" onClick={undoImport} disabled={undo.state === 'working'}>
                {undo.state === 'working' ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />} Undo import
              </Button>
              <Button variant="ghost" onClick={reset}>Import another file</Button>
            </div>
          </>
        )}
      </Card>
    )
  }

  if (!draft || !ex || !review) return null
  const p = draft.project
  const flag = (k: keyof DraftProject) => review.project[k]
  const amber = (k: keyof DraftProject) => (flag(k) ? 'border-warning bg-warning-bg' : '')
  const rows = draft.units.map((u, i) => ({ u, i })).filter(({ i }) => !onlyIssues || review.units[i])
  const pages = Math.max(1, Math.ceil(rows.length / PAGE))
  const shown = rows.slice((Math.min(page, pages) - 1) * PAGE, Math.min(page, pages) * PAGE)
  const show = {
    phase: kind !== 'apartment', tower: kind === 'apartment' || kind === 'commercial' || kind === 'mixed', floor: kind === 'apartment' || kind === 'commercial' || kind === 'mixed',
    bhk: kind === 'apartment' || kind === 'villa' || kind === 'mixed', dimensions: kind === 'plotted' || kind === 'villa' || kind === 'mixed', corner: kind === 'plotted' || kind === 'villa' || kind === 'mixed',
  }
  const issues = Object.values(review.units).filter((x) => x.error.length || x.check.length).length

  // ── Review ────────────────────────────────────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4 pb-24">
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
        <Button variant="ghost" size="sm" onClick={reset}><ArrowLeft aria-hidden /> {rd ? 'Back to Import inventory' : 'Choose another file'}</Button>
        <FileText className="size-4" aria-hidden /> <span className="truncate">{fileName}</span>
        <Badge>{KIND_NAME[ex.kind]}</Badge>
        {rd && <Badge tone="brand"><Sparkles className="size-3" aria-hidden /> Prepared by Production X</Badge>}
        {draft.source === 'sheet' && <Badge tone="info">Read from the sheet</Badge>}
      </div>

      {rd && (
        <Alert tone="info" title="Check the draft, then confirm">
          {rd.staffMessage && <p>Production X: {rd.staffMessage}</p>}
          <p>Fix anything amber or red, then confirm. Nothing is added to your inventory until you do.</p>
          {!changes.open ? (
            <Button variant="secondary" size="sm" className="mt-2" onClick={() => setChanges({ open: true, note: '' })}>Ask Production X for changes</Button>
          ) : (
            <div className="mt-2 space-y-2">
              <Field label="What should change?" error={changes.error}>
                <Textarea value={changes.note} rows={2} maxLength={1000} onChange={(e) => setChanges({ ...changes, note: e.target.value })} />
              </Field>
              <div className="flex gap-2">
                <Button size="sm" disabled={busyRequest === rd.id || !changes.note.trim()} onClick={async () => {
                  const e = await requestAction(rd.id, 'changes', changes.note)
                  if (e) setChanges({ ...changes, error: e }); else router.push(`/${orgSlug}/projects/import`)
                }}>{busyRequest === rd.id ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Send back</Button>
                <Button size="sm" variant="ghost" onClick={() => setChanges({ open: false, note: '' })}>Cancel</Button>
              </div>
            </div>
          )}
        </Alert>
      )}
      {draft.source === 'local' && (
        <Alert tone="warning" title="Extracted locally — please review carefully">
          This file was read with the built-in reader, without AI. Check names, rates and every unit row before confirming.
        </Alert>
      )}
      {draft.notes.filter((n) => !/^Extracted locally/.test(n)).length > 0 && (
        <Alert tone="info" title="Notes on the file">
          <ul className="list-disc pl-4">{draft.notes.filter((n) => !/^Extracted locally/.test(n)).map((n, i) => <li key={i}>{n}</li>)}</ul>
        </Alert>
      )}
      {(overProjects || overUnits) && (
        <Alert tone="warning" title="This import goes over your plan">
          {overProjects && <p>Your plan includes {limits.projects.max} project{limits.projects.max === 1 ? '' : 's'} and you have {limits.projects.used}.</p>}
          {overUnits && <p>Your plan includes {limits.units.max?.toLocaleString('en-IN')} units; you have {limits.units.used.toLocaleString('en-IN')} and this file adds {draft.units.length.toLocaleString('en-IN')}.</p>}
          <p className="mt-1"><Link className="font-medium underline" href={`/${orgSlug}/billing`}>Choose a plan</Link> to add more, or remove rows below.</p>
        </Alert>
      )}
      {error && <Alert tone="danger" title="Not saved">{error.text}{error.code === 'PLAN_LIMIT' && <> <Link className="underline" href={`/${orgSlug}/billing`}>Plan & billing</Link></>}</Alert>}

      {/* Where the units go */}
      <Card className="space-y-3 p-4">
        <fieldset>
          <legend className="mb-2 text-[13px] font-semibold">Where should these units go?</legend>
          <div className="flex flex-wrap gap-2" role="radiogroup">
            {([['new', 'Create a new project + inventory'], ['existing', 'Add inventory to an existing project']] as const).map(([m, label]) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} disabled={(m === 'existing' && projects.length === 0) || !!rd?.projectId}
                onClick={() => setMode(m)}
                className={cn('min-h-10 rounded-lg border px-3 text-[13px] font-medium', mode === m ? 'border-brand bg-brand-light text-brand' : 'border-default bg-surface text-foreground hover:bg-surface-hover', 'disabled:opacity-50')}>
                {label}
              </button>
            ))}
          </div>
        </fieldset>
        {mode === 'existing' && (
          <Field label="Project" required>
            <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} disabled={!!rd?.projectId}>
              <option value="">Choose a project…</option>
              {projects.map((x) => <option key={x.id} value={x.id}>{x.name} · {KIND_LABEL[x.kind]}</option>)}
            </Select>
          </Field>
        )}
      </Card>

      {/* Project card */}
      {mode === 'new' && (
        <Card className="space-y-3 p-4">
          <h2 className="text-[14px] font-semibold">Project</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Project name" required hint={flag('name')}>
              <Input className={amber('name')} value={p.name ?? ''} maxLength={200} onChange={(e) => setProject({ name: textOrNull(e.target.value) })} />
            </Field>
            <Field label="Type" required hint={flag('kind')}>
              <Select className={amber('kind')} value={p.kind ?? ''} onChange={(e) => setProject({ kind: (e.target.value || null) as ProjectKind | null })}>
                <option value="">Choose…</option>
                {PROJECT_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </Select>
            </Field>
            <Field label="Location / corridor" hint={flag('location')}>
              <Input className={amber('location')} value={p.location ?? ''} maxLength={300} onChange={(e) => setProject({ location: textOrNull(e.target.value) })} />
            </Field>
            <Field label="City"><Input value={p.city ?? ''} maxLength={120} onChange={(e) => setProject({ city: textOrNull(e.target.value) })} /></Field>
            <Field label="Approval number" hint={flag('approvalNumber') ?? 'RERA, HMDA LP or DTCP number'}>
              <div className="flex gap-2">
                <Select aria-label="Approval authority" className="w-28 shrink-0" value={p.approvalAuthority ?? ''} onChange={(e) => setProject({ approvalAuthority: (e.target.value || null) as DraftProject['approvalAuthority'] })}>
                  <option value="">—</option>{AUTHORITIES.map((a) => <option key={a} value={a}>{a}</option>)}
                </Select>
                <Input className={amber('approvalNumber')} value={p.approvalNumber ?? ''} maxLength={120} onChange={(e) => setProject({ approvalNumber: textOrNull(e.target.value) })} />
              </div>
            </Field>
            <Field label="Base rate (₹)" hint={flag('baseRate')}>
              <div className="flex gap-2">
                <Input className={amber('baseRate')} inputMode="decimal" value={inr(p.baseRate)} onChange={(e) => setProject({ baseRate: numOrNull(e.target.value) })} />
                <Select aria-label="Per" className="w-32 shrink-0" value={p.baseRateUnit ?? ''} onChange={(e) => setProject({ baseRateUnit: (e.target.value || null) as DraftProject['baseRateUnit'] })}>
                  <option value="">per…</option>{AREA_UNITS.map((u) => <option key={u} value={u}>per {AREA_LABEL[u]}</option>)}
                </Select>
              </div>
            </Field>
          </div>
          {(p.pricingRules.length > 0 || p.highlights.length > 0) && (
            <div className="grid gap-3 text-[13px] sm:grid-cols-2">
              {p.pricingRules.length > 0 && <div><p className="mb-1 font-medium">Pricing rules found</p><ul className="list-disc pl-4 text-muted">{p.pricingRules.map((r, i) => <li key={i}>{r}</li>)}</ul></div>}
              {p.highlights.length > 0 && <div><p className="mb-1 font-medium">Highlights</p><ul className="list-disc pl-4 text-muted">{p.highlights.map((r, i) => <li key={i}>{r}</li>)}</ul></div>}
            </div>
          )}
        </Card>
      )}

      {/* Sheet columns */}
      {ex.sheet && (
        <Card className="space-y-3 p-4">
          <div>
            <h2 className="text-[14px] font-semibold">Columns</h2>
            <p className="text-[12px] text-muted">Change a match to re-read the rows (edits to unit rows are reset). Your choices are remembered for the next file.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {ex.sheet.headers.map((h, i) => (
              <label key={i} className="flex items-center gap-2 text-[13px]">
                <span className="w-1/2 truncate text-muted" title={h}>{h || `Column ${i + 1}`}</span>
                <Select className="w-1/2" value={fields[i] ?? ''} onChange={(e) => {
                  const v = (e.target.value || null) as UnitField | null
                  const next = fields.map((f, j) => (j === i ? v : f))
                  if (h) setChangedColumns({ ...changedColumns, [h]: v ?? 'ignore' })
                  rematch(next)
                }}>
                  <option value="">Not matched</option>
                  {UNIT_FIELDS.map((f) => <option key={f} value={f}>{UNIT_FIELD_LABEL[f]}</option>)}
                </Select>
              </label>
            ))}
          </div>
          {(ex.unknown.facing.length > 0 || ex.unknown.status.length > 0) && (
            <div className="space-y-2 border-t border-default pt-3">
              <p className="text-[13px] font-medium">Words Rio didn’t recognise</p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {ex.unknown.facing.map((w) => (
                  <label key={`f-${w}`} className="flex items-center gap-2 text-[13px]">
                    <span className="w-1/2 truncate">Facing “{w}”</span>
                    <Select className="w-1/2" value={facingMap[w] ?? ''} onChange={(e) => { const m = { ...facingMap, [w]: e.target.value }; setFacingMap(m); rematch(fields, m, statusMap) }}>
                      <option value="">Leave empty</option>{FACINGS.map((f) => <option key={f} value={f}>{f}</option>)}
                    </Select>
                  </label>
                ))}
                {ex.unknown.status.map((w) => (
                  <label key={`s-${w}`} className="flex items-center gap-2 text-[13px]">
                    <span className="w-1/2 truncate">Status “{w}”</span>
                    <Select className="w-1/2" value={statusMap[w] ?? ''} onChange={(e) => { const m = { ...statusMap, [w]: e.target.value }; setStatusMap(m); rematch(fields, facingMap, m) }}>
                      <option value="">Available</option>{UNIT_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                    </Select>
                  </label>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Units */}
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-semibold">{draft.units.length.toLocaleString('en-IN')} unit{draft.units.length === 1 ? '' : 's'}</h2>
            {issues > 0 && <p className="text-[12px] text-muted">{issues} row{issues === 1 ? '' : 's'} highlighted — red must be fixed, amber is worth a check.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {issues > 0 && <Button variant="secondary" size="sm" onClick={() => { setOnlyIssues(!onlyIssues); setPage(1) }}>{onlyIssues ? 'Show all rows' : 'Show rows to check'}</Button>}
            <Button variant="secondary" size="sm" onClick={addUnit}><Plus aria-hidden /> Add row</Button>
          </div>
        </div>
        <TableShell>
          <Table>
            <THead>
              <tr>
                <TH>Unit / plot no.</TH>
                {show.phase && <TH>Phase</TH>}
                {show.tower && <TH>Tower</TH>}
                {show.floor && <TH>Floor</TH>}
                {show.bhk && <TH>BHK / type</TH>}
                <TH>Area</TH>
                {show.dimensions && <TH>Dimensions</TH>}
                <TH>Facing</TH>
                {show.corner && <TH>Corner</TH>}
                <TH>Price (₹)</TH>
                <TH>Status</TH>
                <TH><span className="sr-only">Remove</span></TH>
              </tr>
            </THead>
            <TBody>
              {shown.map(({ u, i }) => {
                const r = review.units[i]
                const bad = !!r?.error.length, check = !bad && !!r?.check.length
                const cell = 'h-8 min-w-0 px-2 text-[12px]'
                return (
                  <tr key={i} className={cn(bad && 'bg-danger-bg', check && 'bg-warning-bg')}>
                    <TD>
                      <Input aria-label={`Unit number, row ${i + 1}`} className={cn(cell, 'w-24', bad && 'border-danger')} value={u.code} maxLength={60} onChange={(e) => setUnit(i, { code: e.target.value })} />
                      {r && (r.error.length > 0 || r.check.length > 0) && (
                        <p className={cn('mt-0.5 flex items-center gap-1 text-[11px]', bad ? 'text-danger' : 'text-warning')}><AlertTriangle className="size-3 shrink-0" aria-hidden />{[...r.error, ...r.check].join(' · ')}</p>
                      )}
                    </TD>
                    {show.phase && <TD><Input aria-label={`Phase, row ${i + 1}`} className={cn(cell, 'w-20')} value={u.phase ?? ''} maxLength={60} onChange={(e) => setUnit(i, { phase: textOrNull(e.target.value) })} /></TD>}
                    {show.tower && <TD><Input aria-label={`Tower, row ${i + 1}`} className={cn(cell, 'w-20')} value={u.tower ?? ''} maxLength={60} onChange={(e) => setUnit(i, { tower: textOrNull(e.target.value) })} /></TD>}
                    {show.floor && <TD><Input aria-label={`Floor, row ${i + 1}`} inputMode="numeric" className={cn(cell, 'w-14')} value={u.floor ?? ''} onChange={(e) => { const n = parseInt(e.target.value, 10); setUnit(i, { floor: Number.isFinite(n) ? Math.max(-5, Math.min(300, n)) : null }) }} /></TD>}
                    {show.bhk && <TD><Input aria-label={`BHK, row ${i + 1}`} className={cn(cell, 'w-20')} value={u.bhk ?? ''} maxLength={30} onChange={(e) => setUnit(i, { bhk: textOrNull(e.target.value) })} /></TD>}
                    <TD>
                      <div className="flex gap-1">
                        <Input aria-label={`Area, row ${i + 1}`} inputMode="decimal" className={cn(cell, 'w-20 tabular-nums', u.area == null && 'border-danger')} value={u.area ?? ''} onChange={(e) => setUnit(i, { area: numOrNull(e.target.value) })} />
                        <Select aria-label={`Area unit, row ${i + 1}`} className={cn(cell, 'w-20')} value={u.areaUnit ?? ''} onChange={(e) => setUnit(i, { areaUnit: (e.target.value || null) as DraftUnit['areaUnit'] })}>
                          <option value="">—</option>{AREA_UNITS.map((a) => <option key={a} value={a}>{AREA_LABEL[a]}</option>)}
                        </Select>
                      </div>
                    </TD>
                    {show.dimensions && <TD><Input aria-label={`Dimensions, row ${i + 1}`} className={cn(cell, 'w-24')} value={u.dimensions ?? ''} maxLength={60} onChange={(e) => setUnit(i, { dimensions: textOrNull(e.target.value) })} /></TD>}
                    <TD>
                      <Select aria-label={`Facing, row ${i + 1}`} className={cn(cell, 'w-28')} value={u.facing ?? ''} onChange={(e) => setUnit(i, { facing: (e.target.value || null) as DraftUnit['facing'] })}>
                        <option value="">—</option>{FACINGS.map((f) => <option key={f} value={f}>{f}</option>)}
                      </Select>
                    </TD>
                    {show.corner && <TD><input type="checkbox" aria-label={`Corner, row ${i + 1}`} className="size-4 accent-[var(--brand)]" checked={u.corner} onChange={(e) => setUnit(i, { corner: e.target.checked })} /></TD>}
                    <TD><Input aria-label={`Price, row ${i + 1}`} inputMode="decimal" className={cn(cell, 'w-28 tabular-nums')} value={inr(u.price)} onChange={(e) => setUnit(i, { price: numOrNull(e.target.value) })} /></TD>
                    <TD>
                      <Select aria-label={`Status, row ${i + 1}`} className={cn(cell, 'w-28')} value={u.status} onChange={(e) => setUnit(i, { status: e.target.value as DraftUnit['status'] })}>
                        {UNIT_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                      </Select>
                    </TD>
                    <TD><Button variant="ghost" size="icon" aria-label={`Remove row ${i + 1}`} onClick={() => removeUnit(i)}><Trash2 aria-hidden /></Button></TD>
                  </tr>
                )
              })}
              {shown.length === 0 && <tr><TD colSpan={12} className="py-6 text-center text-muted">{onlyIssues ? 'Nothing left to check.' : 'No units yet — add a row.'}</TD></tr>}
            </TBody>
          </Table>
        </TableShell>
        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 text-[12px] text-muted">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
            <span>Page {Math.min(page, pages)} of {pages}</span>
            <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        )}
      </Card>

      {/* Confirm bar */}
      <div className="sticky bottom-0 z-10 -mx-4 border-t border-default bg-surface px-4 py-3 sm:mx-0 sm:rounded-xl sm:border">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] text-muted" aria-live="polite">
            {review.blocking.length ? review.blocking.join(' ') : mode === 'existing' && !projectId ? 'Choose the project to add the units to.' : `Ready: ${draft.units.length.toLocaleString('en-IN')} units${mode === 'new' ? ' in a new project' : target ? ` into ${target.name}` : ''}.`}
          </p>
          <Button onClick={confirm} disabled={!canConfirm || phase === 'saving'}>
            {phase === 'saving' ? <Loader2 className="animate-spin" aria-hidden /> : <CheckCircle2 aria-hidden />} {mode === 'new' ? 'Confirm & create' : 'Confirm & add units'}
          </Button>
        </div>
      </div>
    </div>
  )
}
