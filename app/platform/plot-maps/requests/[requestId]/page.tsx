import { HintLine } from '@/components/ui'
// app/platform/plot-maps/requests/[requestId]/page.tsx — one map set-up request in the console: the sent file (a
// 10-minute link, only while the request is open), the workspace's note or requested changes, what Rio's background
// engine found (counts and flagged plot numbers — never units, prices or buyers), the draft's page with its outlines,
// and the steps: run the engine, refine in the editor, send the preview, take it back, or return the request.
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getConsoleAccess } from '@/lib/auth/platform'
import { can, type StaffRole } from '@/lib/platform/portal'
import { createServiceClient } from '@/lib/supabase/server'
import { MAP_OPEN, MAP_STATUS_STAFF, getMapRequest, mapRequestFileUrl } from '@/lib/plots/map-requests'
import { PLOT_MAP_BUCKET } from '@/lib/plots/files'
import { Alert, Badge, Card } from '@/components/ui'
import { PageHeader } from '@/components/platform/ConsoleUI'
import { MapRequestActions } from '@/components/platform/MapRequestActions'
import { visionConfigured } from '@/lib/plots/vision'
import { TracePreview } from '@/components/plots/TracePreview'
import type { Pt } from '@/lib/plots/geometry'

export const metadata: Metadata = { title: 'Map request' }
export const dynamic = 'force-dynamic'

const when = (iso: string | null) => iso ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso)) : '—'

export default async function MapRequestPage({ params }: { params: Promise<{ requestId: string }> }) {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  if (!can(access.role as StaffRole, 'plotMapSetup')) return <Alert tone="warning">Only the Platform Owner, platform admins and support work on map requests.</Alert>
  const { requestId } = await params
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) notFound()
  const db = createServiceClient()
  const r = await getMapRequest(db as never, requestId)
  if (!r) notFound()
  const open = MAP_OPEN.includes(r.status)
  const [{ data: org }, { data: project }, fileUrl, version] = await Promise.all([
    db.from('organisations').select('name').eq('id', r.org_id).maybeSingle(),
    db.from('projects').select('name').eq('id', r.project_id).maybeSingle(),
    mapRequestFileUrl(db as never, r),
    // The draft is shown only while the request is open (the customer-initiated exception).
    open && r.version_id ? db.from('plot_map_versions').select('id, version_no, status, image_path, image_width, image_height').eq('id', r.version_id).maybeSingle().then((x) => x.data) : Promise.resolve(null),
  ])
  const [shapes, image] = version ? await Promise.all([
    db.from('plot_map_shapes').select('label, points').eq('version_id', version.id).limit(2000).then((x) => (x.data ?? []) as { label: string; points: Pt[] }[]),
    db.storage.from(PLOT_MAP_BUCKET).createSignedUrl(version.image_path, 600).then((x) => x.data?.signedUrl ?? null),
  ]) : [[], null]
  const rep = r.engine_report
  const flagged = new Set([...(rep?.unnumbered ?? []), ...(rep?.duplicates ?? [])])
  const editable = version && (version.status === 'draft' || version.status === 'rejected') && r.status === 'processing'
  return (
    <div className="space-y-5">
      <Link href="/platform/plot-maps/requests" className="text-[13px] text-brand hover:underline">← Map requests</Link>
      <PageHeader title={org?.name ?? 'Workspace'} description={`${project?.name ?? 'Project'} · ${r.file_name}`}
        actions={<Badge tone={r.status === 'pending_review' ? 'warning' : r.status === 'preview_sent' ? 'brand' : r.status === 'live' ? 'success' : 'neutral'}>{MAP_STATUS_STAFF[r.status]}</Badge>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="space-y-2 p-4 text-[13px] lg:col-span-1">
          <p><span className="text-muted">Sent</span> {when(r.created_at)}</p>
          <p><span className="text-muted">File</span> {r.file_kind.toUpperCase()} · {Math.max(1, Math.round(r.file_bytes / 1024))} KB</p>
          {fileUrl ? <p><a className="font-medium text-brand hover:underline" href={fileUrl} target="_blank" rel="noopener noreferrer">Download the file</a> <span className="text-muted">(link valid 10 minutes)</span></p>
            : <p className="text-muted">{open ? 'The file is not available.' : 'The file was deleted when the request closed.'}</p>}
          {r.note && <p><span className="text-muted">Workspace note</span><br />{r.note}</p>}
          {r.client_message && <p><span className="font-medium text-warning">Changes asked</span><br />{r.client_message}</p>}
          {r.staff_message && <p><span className="text-muted">Our message</span><br />{r.staff_message}</p>}
          {r.sent_at && <p><span className="text-muted">Preview sent</span> {when(r.sent_at)}</p>}
          {r.closed_at && <p><span className="text-muted">Closed</span> {when(r.closed_at)}</p>}
        </Card>
        <Card className="space-y-3 p-4 lg:col-span-2">
          <h2 className="text-[14px] font-semibold">Steps</h2>
          {open ? <MapRequestActions requestId={r.id} status={r.status} kind={r.file_kind} hasDraft={!!r.version_id} pages={rep?.pages ?? null} fileUrl={fileUrl} visionOn={visionConfigured()} /> : <p className="text-[13px] text-muted">This request is closed.</p>}
          {editable && <Link className="inline-flex text-[13px] font-medium text-brand hover:underline" href={`/platform/plot-maps/${r.org_id}/${r.project_id}/${version!.id}`}>Open in Studio: editor, bulk import, QA, backdrop →</Link>}
          <HintLine className="text-[12px] text-muted">Rio’s background engine runs on our server at no cost (no AI): it reads closed outlines and plot numbers from DXF, vector PDF and SVG. For pictures and scanned PDFs, Rio Vision Extract (AI) can propose outlines to check, or draw them by hand. It only ever makes a draft; the workspace approves it to go live.</HintLine>
        </Card>
      </div>
      {rep && open && (
        <Card className="space-y-2 p-4 text-[13px]">
          <h2 className="text-[14px] font-semibold">What the engine found{rep.page ? ` (page ${rep.page})` : ''}</h2>
          {rep.mode === 'image' ? <p>A picture: draw the plots in the editor, or run Rio Vision Extract (AI).</p> : (
            <>
              {rep.mode === 'vision' && <p className="font-medium text-warning">Outlines follow the drawn lines{rep.vision ? ` (${rep.vision.cells} closed cells${rep.vision.cropped === 'staff' ? ', your crop box' : rep.vision.cropped === 'auto' ? ', block of plots found automatically' : ''})` : ''}; the AI only read the numbers. Check every number before sending.</p>}
              <p><strong className="tabular-nums">{rep.plots ?? 0}</strong> plots · {rep.numbered ?? 0} numbered · {rep.closedOutlines ?? 0} closed outlines in the file</p>
              {(rep.unnumbered?.length ?? 0) > 0 && <p className="text-warning">Unnumbered: {rep.unnumbered!.join(', ')}</p>}
              {(rep.duplicates?.length ?? 0) > 0 && <p className="text-warning">Number used twice: {rep.duplicates!.join(', ')}</p>}
              {(rep.overlaps?.length ?? 0) > 0 && <p className="text-warning">Overlapping: {rep.overlaps!.map(([a, b]) => `${a} / ${b}`).join(', ')}</p>}
              {(rep.unusedNumbers?.length ?? 0) > 0 && <p className="text-muted">Numbers outside any outline: {rep.unusedNumbers!.join(', ')}</p>}
              {rep.mode === 'vision' && rep.visionDropped && <p className="text-[12px] text-muted">Set aside: {rep.visionDropped.parks} green/park, {rep.visionDropped.roads} road or outside, {rep.visionDropped.oversize} boundary-sized or tiny{rep.vision?.skippedByAi ? `, ${rep.vision.skippedByAi} marked non-plot by the AI` : ''}.{rep.vision?.unplaced ? ` ${rep.vision.unplaced} numbers read outside any plot.` : ''}{rep.vision?.read != null ? ` The AI read ${rep.vision.read} numbers; ${rep.vision.placed ?? 0} landed on a plot.` : ''}{rep.vision?.numbering ? ` Numbering style: ${rep.vision.numbering}.` : ''}{(rep.vision?.tilesFailed ?? 0) > 0 ? ` ${rep.vision!.tilesFailed} of ${rep.vision!.tiles} tiles could not be read: some numbers may be missing.` : ''}</p>}
              {rep.dropped && <p className="text-[12px] text-muted">Left out: {rep.dropped.tooLarge} boundary/large, {rep.dropped.containers} blocks, {rep.dropped.tooSmall} tiny, {rep.dropped.sameOutline} repeated, {rep.dropped.notPlotSized} not plot-sized, {rep.dropped.invalid} unusable.</p>}
              {rep.pages && rep.pages.length > 1 && <p className="text-[12px] text-muted">Closed outlines per page: {rep.pages.map((p) => `p${p.page}: ${p.closed}`).join(' · ')}</p>}
            </>
          )}
        </Card>
      )}
      {version && image && (
        <TracePreview imageUrl={image} width={version.image_width!} height={version.image_height!}
          shapes={shapes.map((s) => ({ label: s.label, points: s.points, flagged: [...flagged].some((f) => s.label === f || s.label.startsWith(`${f} (`)) }))} />
      )}
    </div>
  )
}
