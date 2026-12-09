'use client'
// components/gallery/TourAdmin.tsx — owners, admins and managers add 360° scenes (equirectangular 2:1 pictures), remove
// them and publish the public tour page. A picture goes straight to private storage on a one-time signed URL; the server
// then checks it and stores a 4K and a phone-sized WebP. Nothing is public until the tour is published.
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Globe, ImagePlus, Trash2 } from 'lucide-react'
import { Alert, Button } from '@/components/ui'
import { Switch } from '@/components/ui/switch'
import { createClient } from '@/lib/supabase/client'
import { GALLERY_BUCKET, GALLERY_LIMITS } from '@/lib/plots/gallery'
import { TOUR_LIMITS } from '@/lib/plots/tour'

export function TourAdmin({ orgId, projectId, scenes, isPublic, publicUrl }: { orgId: string; projectId: string; scenes: { id: string; name: string }[]; isPublic: boolean; publicUrl: string | null }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function call(body: Record<string, unknown>) {
    const res = await fetch('/api/plot-maps/gallery/tour', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, projectId, ...body }) })
    const out = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(out.error ?? 'Something went wrong. Please try again.')
    return out
  }
  async function run(kind: string, body: Record<string, unknown>) {
    setBusy(kind); setError(null)
    try { await call(body); router.refresh() } catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }
  async function upload(file: File) {
    setError(null)
    if (!name.trim()) return setError('Name the scene first, for example “Living room”.')
    if (file.size > GALLERY_LIMITS.uploadBytes) return setError('The picture is larger than 16 MB.')
    setBusy('upload')
    try {
      const ticket = await call({ action: 'start' })
      const { error: upErr } = await createClient().storage.from(GALLERY_BUCKET).uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: 'application/octet-stream' })
      if (upErr) throw new Error('The upload did not go through. Please try again.')
      await call({ action: 'add', path: ticket.path, name })
      setName(''); router.refresh()
    } catch (e) { setError((e as Error).message) } finally { setBusy(null); if (input.current) input.current.value = '' }
  }

  return (
    <section aria-label="360° tour settings" className="surface-raised space-y-3 rounded-xl border border-default bg-surface p-4">
      <p className="text-[13px] font-medium text-foreground">360° tour</p>
      <p className="text-[12px] text-muted">Add panoramas shot as 360° pictures (twice as wide as tall, at least {TOUR_LIMITS.minWidth} px wide, up to 16 MB). Up to {TOUR_LIMITS.maxScenes} scenes.</p>
      <ul className="space-y-1">
        {scenes.map((s) => (
          <li key={s.id} className="flex min-h-11 items-center justify-between rounded-lg border border-default px-3 text-[13px]">
            <span>{s.name}</span>
            <Button size="sm" variant="ghost" aria-label={`Remove ${s.name}`} loading={busy === s.id} disabled={busy !== null} onClick={() => void run(s.id, { action: 'remove', sceneId: s.id })}><Trash2 aria-hidden /></Button>
          </li>
        ))}
      </ul>
      {scenes.length < TOUR_LIMITS.maxScenes && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex-1 min-w-[180px] text-[12px] text-muted">Scene name
            <input value={name} maxLength={TOUR_LIMITS.nameMax} onChange={(e) => setName(e.target.value)} placeholder="Living room" className="mt-1 h-10 w-full rounded-lg border border-default bg-surface px-3 text-[14px] text-foreground" />
          </label>
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Choose the 360° picture" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f) }} />
          <Button size="sm" variant="secondary" loading={busy === 'upload'} disabled={busy !== null} onClick={() => input.current?.click()}><ImagePlus aria-hidden /> Add scene</Button>
        </div>
      )}
      <div className="border-t border-default pt-3">
        <Switch checked={isPublic} disabled={busy !== null || (!isPublic && scenes.length === 0)} label="Publish the tour on the project’s public page"
          description={isPublic && publicUrl ? `Live at ${publicUrl}` : 'Anyone with the link can view the scenes. Off by default.'}
          onChange={(v) => void run('publish', { action: 'publish', published: v })} />
        {isPublic && publicUrl && <a href={publicUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-brand underline-offset-2 hover:underline"><Globe aria-hidden className="size-4" /> Open the public tour</a>}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
    </section>
  )
}
