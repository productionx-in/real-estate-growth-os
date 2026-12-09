'use client'
// components/gallery/GalleryAdmin.tsx — owners, admins and managers switch the Virtual Sales Gallery on for a project
// and upload its 3D aerial. The picture goes straight to private storage on a one-time signed URL; the server then
// checks it, resizes it (WebP, ≤4096 px, plus a ≤2048 px mobile copy) and attaches it. Nothing is public.
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ImagePlus, Trash2 } from 'lucide-react'
import { Alert, Button } from '@/components/ui'
import { Switch } from '@/components/ui/switch'
import { createClient } from '@/lib/supabase/client'
import { GALLERY_BUCKET, GALLERY_LIMITS } from '@/lib/plots/gallery'

export function GalleryAdmin({ orgId, projectId, enabled, hasAerial }: { orgId: string; projectId: string; enabled: boolean; hasAerial: boolean }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<'enable' | 'upload' | 'remove' | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function call(body: Record<string, unknown>) {
    const res = await fetch('/api/plot-maps/gallery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, projectId, ...body }) })
    const out = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(out.error ?? 'Something went wrong. Please try again.')
    return out
  }
  async function run(kind: 'enable' | 'remove', body: Record<string, unknown>) {
    setBusy(kind); setError(null)
    try { await call(body); router.refresh() } catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }
  async function upload(file: File) {
    setError(null)
    if (file.size > GALLERY_LIMITS.uploadBytes) return setError('The picture is larger than 16 MB.')
    setBusy('upload')
    try {
      const ticket = await call({ action: 'start' })
      const { error: upErr } = await createClient().storage.from(GALLERY_BUCKET).uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: 'application/octet-stream' })
      if (upErr) throw new Error('The upload did not go through. Please try again.')
      await call({ action: 'finish', path: ticket.path })
      router.refresh()
    } catch (e) { setError((e as Error).message) } finally { setBusy(null); if (input.current) input.current.value = '' }
  }

  return (
    <section aria-label="Virtual Sales Gallery settings" className="surface-raised space-y-3 rounded-xl border border-default bg-surface p-4">
      <Switch checked={enabled} disabled={busy !== null} label="Show the Virtual Sales Gallery for this project"
        description="A visual sales view beside the plot map: a 3D aerial with live plot colours and a presentation mode."
        onChange={(v) => void run('enable', { action: 'enable', enabled: v })} />
      <div className="space-y-2 border-t border-default pt-3">
        <p className="text-[13px] font-medium text-foreground">3D aerial</p>
        <p className="text-[12px] text-muted">A PNG, JPG or WebP up to 16 MB, rendered from the same top view as your plot map so every outline lines up (within 2%). We store a 4K and a phone-sized copy.</p>
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Choose the aerial picture"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f) }} />
          <Button size="sm" variant="secondary" loading={busy === 'upload'} disabled={busy !== null} onClick={() => input.current?.click()}><ImagePlus aria-hidden /> {hasAerial ? 'Replace aerial' : 'Upload aerial'}</Button>
          {hasAerial && <Button size="sm" variant="ghost" loading={busy === 'remove'} disabled={busy !== null} onClick={() => void run('remove', { action: 'remove' })}><Trash2 aria-hidden /> Remove</Button>}
        </div>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
    </section>
  )
}
