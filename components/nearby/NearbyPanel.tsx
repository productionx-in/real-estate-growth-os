'use client'
// components/nearby/NearbyPanel.tsx — "Nearby & Connectivity" on the project page. Everyone with access sees each place's
// distance, drive time and a one-tap Directions button. Owners and admins can also add, edit, hide from buyers, reorder and
// remove places, and press "Auto-fetch nearby" (needs the platform's Maps key; without it, everything else works by hand).
import { useCallback, useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Eye, EyeOff, Loader2, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input, Select, Field } from '@/components/ui/field'
import { Alert } from '@/components/ui/alert'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { CATEGORY_LABELS, LANDMARK_CATEGORIES, directionsUrl, type Landmark, type LandmarkCategory } from '@/lib/nearby'
import { PlaceCard } from './PlaceCard'

interface Loaded { landmarks: Landmark[]; project: { point: { lat: number; lng: number } | null }; canManage: boolean; autoFetch: { configured: boolean; cooldownMinutes: number } }
interface Draft { id: string | null; name: string; category: LandmarkCategory; lat: string; lng: string; minutes: string }
const BLANK: Draft = { id: null, name: '', category: 'hospital', lat: '', lng: '', minutes: '' }

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, data: data as Record<string, unknown> & { error?: string } }
}

export function NearbyPanel({ projectId, orgSlug }: { projectId: string; orgSlug: string }) {
  const base = `/api/projects/${projectId}/landmarks`
  const [state, setState] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)

  const load = useCallback(async () => {
    const r = await call(base, 'GET')
    if (r.ok) setState(r.data as unknown as Loaded); else setError(r.data.error ?? 'Could not load nearby places.')
  }, [base])
  // The first read: state is set when the answer arrives, not inside the effect body.
  useEffect(() => { let live = true; void call(base, 'GET').then((r) => { if (!live) return; if (r.ok) setState(r.data as unknown as Loaded); else setError(r.data.error ?? 'Could not load nearby places.') }); return () => { live = false } }, [base])

  const run = async (key: string, fn: () => Promise<{ ok: boolean; data: { error?: string } }>, done?: string) => {
    setBusy(key); setError(null); setNotice(null)
    const r = await fn()
    setBusy(null)
    if (!r.ok) { setError(r.data.error ?? 'Something went wrong.'); return false }
    if (done) setNotice(done)
    await load()
    return true
  }

  if (!state && !error) return <div className="space-y-2" aria-busy="true"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
  if (!state) return <Alert tone="danger">{error}</Alert>
  const { landmarks, canManage, project, autoFetch } = state

  const move = (i: number, d: -1 | 1) => {
    const ids = landmarks.map((l) => l.id); const j = i + d
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    void run('order', () => call(`${base}/reorder`, 'POST', { ids }))
  }
  const save = async () => {
    if (!draft) return
    const lat = Number(draft.lat), lng = Number(draft.lng)
    if (!draft.name.trim()) { setError('Give the place a name.'); return }
    if (draft.lat.trim() === '' || draft.lng.trim() === '' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) { setError('Enter a valid latitude (−90 to 90) and longitude (−180 to 180).'); return }
    const minutes = draft.minutes.trim() === '' ? null : Number(draft.minutes)
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440)) { setError('Drive time is a whole number of minutes.'); return }
    const body = { name: draft.name.trim(), category: draft.category, lat, lng, driveMinutes: minutes }
    const ok = await run('save', () => draft.id ? call(`${base}/${draft.id}`, 'PATCH', body) : call(base, 'POST', body), draft.id ? 'Place updated.' : 'Place added.')
    if (ok) setDraft(null)
  }

  return (
    <section aria-label="Nearby and connectivity" className="space-y-4" data-testid="nearby-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold text-foreground">Nearby & Connectivity</h3>
          <p className="text-[12px] text-muted">Hospitals, schools, parks, transit and landmarks around the project. Buyers see the visible ones on the shared plot map.</p>
        </div>
        {project.point && <a href={directionsUrl(project.point)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-full border border-default bg-surface px-4 text-[13px] font-semibold text-brand hover:bg-surface-hover">Directions to project</a>}
      </div>

      {!project.point && (
        <Alert tone="warning">
          Set the project’s location to get distances and drive times. <Link className="font-semibold underline" href={`/${orgSlug}/projects/${projectId}/edit`}>Edit project → Location</Link>
        </Alert>
      )}
      {error && <Alert tone="danger" role="alert">{error}</Alert>}
      {notice && <Alert tone="success" role="status">{notice}</Alert>}

      {canManage && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="md" onClick={() => { setDraft({ ...BLANK }); setError(null) }}><Plus aria-hidden /> Add a place</Button>
          <Button variant="secondary" size="md" loading={busy === 'fetch'} disabled={!autoFetch.configured || !project.point || autoFetch.cooldownMinutes > 0}
            onClick={() => void run('fetch', () => call(`${base}/fetch`, 'POST'), 'Nearby places updated.')}>
            <Sparkles aria-hidden /> Auto-fetch nearby
          </Button>
          {!autoFetch.configured && <span className="text-[12px] text-muted">Auto-fetch isn’t set up yet. Add places by hand.</span>}
          {autoFetch.configured && autoFetch.cooldownMinutes > 0 && <span className="text-[12px] text-muted">Fetched a moment ago. Try again in {autoFetch.cooldownMinutes} min.</span>}
        </div>
      )}

      {draft && canManage && (
        <form onSubmit={(e) => { e.preventDefault(); void save() }} className="surface-raised space-y-3 rounded-xl border border-default bg-surface p-4" aria-label={draft.id ? 'Edit place' : 'Add a place'}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" required><Input value={draft.name} maxLength={120} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
            <Field label="Category"><Select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as LandmarkCategory })}>
              {LANDMARK_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}</Select></Field>
            <Field label="Latitude" required><Input inputMode="decimal" value={draft.lat} onChange={(e) => setDraft({ ...draft, lat: e.target.value })} /></Field>
            <Field label="Longitude" required><Input inputMode="decimal" value={draft.lng} onChange={(e) => setDraft({ ...draft, lng: e.target.value })} /></Field>
            <Field label="Drive time (minutes)" hint="Leave blank to estimate from the distance."><Input inputMode="numeric" value={draft.minutes} onChange={(e) => setDraft({ ...draft, minutes: e.target.value })} /></Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => { setDraft(null); setError(null) }}>Cancel</Button>
            <Button type="submit" loading={busy === 'save'}>{draft.id ? 'Save changes' : 'Add place'}</Button>
          </div>
        </form>
      )}

      {landmarks.length === 0 ? (
        <EmptyState title="No nearby places yet" description={canManage ? 'Add hospitals, schools, parks and transit around the project, or auto-fetch them once the project location is set.' : 'An owner or admin can list nearby places here.'} />
      ) : (
        <ul className="space-y-2" aria-label="Nearby places">
          {landmarks.map((l, i) => (
            <PlaceCard key={l.id} place={l} aside={canManage ? (
              <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label={`Manage ${l.name}`}>
                {!l.isVisibleToClients && <span className="mr-1 rounded-full bg-surface-hover px-2 py-0.5 text-[11px] font-medium text-muted">Hidden from buyers</span>}
                <Button variant="ghost" size="icon" aria-label={`Move ${l.name} up`} disabled={i === 0 || busy === 'order'} onClick={() => move(i, -1)}><ArrowUp aria-hidden /></Button>
                <Button variant="ghost" size="icon" aria-label={`Move ${l.name} down`} disabled={i === landmarks.length - 1 || busy === 'order'} onClick={() => move(i, 1)}><ArrowDown aria-hidden /></Button>
                <Button variant="ghost" size="icon" aria-label={l.isVisibleToClients ? `Hide ${l.name} from buyers` : `Show ${l.name} to buyers`} aria-pressed={!l.isVisibleToClients}
                  onClick={() => void run(`vis-${l.id}`, () => call(`${base}/${l.id}`, 'PATCH', { isVisibleToClients: !l.isVisibleToClients }))}>{l.isVisibleToClients ? <Eye aria-hidden /> : <EyeOff aria-hidden />}</Button>
                <Button variant="ghost" size="icon" aria-label={`Edit ${l.name}`} onClick={() => { setError(null); setDraft({ id: l.id, name: l.name, category: l.category, lat: String(l.lat), lng: String(l.lng), minutes: l.driveSource === 'manual' && l.driveMinutes != null ? String(l.driveMinutes) : '' }) }}><Pencil aria-hidden /></Button>
                <Button variant="ghost" size="icon" aria-label={`Remove ${l.name}`} disabled={busy === `del-${l.id}`}
                  onClick={() => { if (window.confirm(`Remove ${l.name} from this project?`)) void run(`del-${l.id}`, () => call(`${base}/${l.id}`, 'DELETE'), 'Place removed.') }}>
                  {busy === `del-${l.id}` ? <Loader2 aria-hidden className="animate-spin" /> : <Trash2 aria-hidden />}</Button>
              </div>
            ) : undefined} />
          ))}
        </ul>
      )}
    </section>
  )
}
