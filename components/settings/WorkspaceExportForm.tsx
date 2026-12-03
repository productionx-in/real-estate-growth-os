'use client'
// components/settings/WorkspaceExportForm.tsx — starts the owner's workspace backup and shows the download link.
import { useState } from 'react'
import { Download, HardDriveDownload } from 'lucide-react'
import { Alert, Button } from '@/components/ui'

interface Result { url: string; bytes: number; counts: { file: string; label: string; rows: number | null }[] }
const size = (b: number) => (b > 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)

export function WorkspaceExportForm({ orgId }: { orgId: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)

  async function run() {
    setBusy(true); setError(null); setResult(null)
    try {
      const res = await fetch('/api/settings/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId }) }).catch(() => null)
      const out = res ? await res.json().catch(() => ({})) : {}
      if (!res?.ok || !out.url) { setError(out.error ?? 'Could not export. Please try again.'); return }
      setResult(out)
    } finally { setBusy(false) }
  }

  const rows = result?.counts.reduce((n, c) => n + (c.rows ?? 0), 0) ?? 0
  return (
    <div className="space-y-3">
      <Button onClick={() => void run()} loading={busy}><HardDriveDownload aria-hidden /> {busy ? 'Preparing your backup…' : 'Export everything'}</Button>
      {busy && <p className="text-[12px] text-muted">Large workspaces can take a minute or two. Keep this page open.</p>}
      {error && <Alert tone="danger">{error}</Alert>}
      {result && (
        <Alert tone="success">
          <p>Your backup is ready: {rows.toLocaleString('en-IN')} records, {size(result.bytes)}.</p>
          <a href={result.url} className="mt-2 inline-flex min-h-9 items-center gap-1.5 font-semibold underline"><Download aria-hidden className="size-4" /> Download the ZIP</a>
          <p className="mt-1 text-[12px]">The link works for 10 minutes.</p>
        </Alert>
      )}
    </div>
  )
}
