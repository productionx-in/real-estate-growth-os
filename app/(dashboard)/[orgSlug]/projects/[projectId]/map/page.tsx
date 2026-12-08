// app/(dashboard)/[orgSlug]/projects/[projectId]/map/page.tsx — the project's Interactive Plot Map (paid add-on,
// activated per project: lib/plots/addons.ts). States:
//   not activated → what it is, and "Request activation" for owners/admins;   pending → request recorded;
//   active, no layout yet → set-up steps and upload;   active → the map (managers+ see set-up progress until published);
//   suspended / expired → the status and reason; nothing of the feature is served (layouts are kept).
// Everyone on the team sees published layouts; owners, admins and managers also upload, publish and share.
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, MapPinned } from 'lucide-react'
import { PageShell } from '@/components/layout/PageShell'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { getModules } from '@/lib/auth/entitlements'
import { ADDONS, STATE_INFO, getProjectAddon } from '@/lib/plots/addons'
import { RequestActivationButton } from '@/components/plots/RequestActivationButton'
import { Badge } from '@/components/ui'
import { getLiveLayout, listLayouts } from '@/lib/dal/plot-layouts'
import { createServiceClient } from '@/lib/supabase/server'
import { PlotMap } from '@/components/plots/PlotMap'
import { AutoRefresh } from '@/components/plots/AutoRefresh'
import { LayoutManager } from '@/components/plots/LayoutManager'
import { SatelliteAlignment } from '@/components/plots/SatelliteAlignment'
import { MapDocuments } from '@/components/plots/MapDocuments'
import { listMapFiles } from '@/lib/dal/plot-map-documents'
import { listReviews } from '@/lib/dal/plot-map-publishing'
import { cn } from '@/lib/utils/cn'
import { getSetupView } from '@/lib/dal/plot-map-setup'
import { SetupProgress } from '@/components/plots/SetupProgress'
import { StaffDrawingAccess } from '@/components/plots/StaffDrawingAccess'
import { getStaffAccess } from '@/lib/dal/plot-map-staff'
import { MapSetupRequest } from '@/components/plots/MapSetupRequest'
import { MAP_OPEN, MAP_STATUS_LABEL, getMapRequest, mapPreview, projectMapRequests } from '@/lib/plots/map-requests'

export const metadata: Metadata = { title: 'Plot map' }
export const dynamic = 'force-dynamic'

export default async function ProjectMapPage({ params, searchParams }: {
  params: Promise<{ orgSlug: string; projectId: string }>
  searchParams: Promise<{ layout?: string; new?: string }>
}) {
  const { orgSlug, projectId } = await params
  const { layout: wanted, new: adding } = await searchParams
  const { org, role, isManager, isAdmin } = await getVerifiedWorkspace(orgSlug)
  // Hold / Book and Quote from a plot: roles that can hold a unit (the status route checks each change, e.g. Booked needs a manager).
  const canAct = ['owner', 'admin', 'manager', 'team_lead', 'sales_exec'].includes(role ?? '')
  const { data: project } = await createServiceClient().from('projects').select('id, name, latitude, longitude').eq('org_id', org.id).eq('id', projectId).maybeSingle()
  if (!project) notFound()
  const back = { href: `/${orgSlug}/projects/${projectId}`, label: project.name }

  const [addon, modules] = await Promise.all([getProjectAddon(org.id, projectId, 'plot_maps'), getModules(org.id)])
  const day = (iso: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(iso))
  if (addon.state !== 'active' || !modules.inventory) {
    const info = STATE_INFO[addon.state]
    return (
      <PageShell title="Plot map" description={project.name} back={back}>
        <div className="surface-raised mx-auto max-w-xl space-y-3 rounded-2xl border border-default bg-surface p-6 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-xl bg-brand-light text-brand"><MapPinned aria-hidden className="size-6" /></span>
          <h2 className="text-[16px] font-semibold text-foreground">{ADDONS.plot_maps.name}</h2>
          <Badge tone={info.tone}>{info.label}</Badge>
          {!modules.inventory ? (
            <p className="text-[13px] text-muted">The plot map shows your inventory, so the Inventory module must be switched on for this workspace.</p>
          ) : addon.state === 'not_purchased' ? (
            <>
              <p className="text-[13px] text-muted">{ADDONS.plot_maps.pitch}</p>
              <p className="text-[13px] text-muted">It is activated per project. Upload your approved layout (PDF or image); each plot is linked to its unit in your inventory, so the map is always current.</p>
              {isAdmin ? <div className="flex justify-center"><RequestActivationButton orgId={org.id} projectId={projectId} /></div>
                : <p className="text-[13px] text-muted">Ask your workspace owner or admin to request it.</p>}
            </>
          ) : (
            <>
              <p className="text-[13px] text-muted">{info.customer}</p>
              {addon.state === 'pending' && addon.requestedAt && <p className="text-[12px] text-subtle">Requested on {day(addon.requestedAt)}.</p>}
              {(addon.state === 'suspended' || addon.state === 'expired') && addon.statusReason && <p className="text-[12px] text-subtle">Reason: {addon.statusReason}</p>}
              {addon.state === 'expired' && addon.validUntil && <p className="text-[12px] text-subtle">Ended on {day(addon.validUntil)}.</p>}
              {addon.state === 'expired' && isAdmin && <div className="flex justify-center"><RequestActivationButton orgId={org.id} projectId={projectId} renewal /></div>}
            </>
          )}
        </div>
      </PageShell>
    )
  }

  const all = await listLayouts(org.id, projectId)
  const visible = isManager ? all : all.filter((l) => l.status === 'published')
  const current = adding ? null : visible.find((l) => l.id === wanted) ?? visible[0] ?? null
  const live = current ? await getLiveLayout(org.id, current.id) : null
  const files = isManager ? await listMapFiles(org.id, projectId) : null
  const reviewList = isManager ? await listReviews(org.id, projectId) : []
  const setup = isManager ? await getSetupView(org.id, projectId) : null
  const staffAccess = isAdmin ? await getStaffAccess(org.id, projectId) : null
  // Managed set-up (20260131): the project's open request, the last closed one, and the preview when it is waiting.
  const requests = isManager ? await projectMapRequests(createServiceClient() as never, org.id, projectId, 3) : []
  const openReq = requests.find((r) => MAP_OPEN.includes(r.status)) ?? null
  const lastReq = openReq ? null : requests[0] ?? null
  const preview = openReq?.status === 'preview_sent' ? await getMapRequest(createServiceClient() as never, openReq.id, org.id).then((r) => r ? mapPreview(createServiceClient() as never, org.id, r) : null) : null
  const reviews: Record<string, { action: string; comment: string | null; actorName: string | null; at: string }[]> = {}
  for (const r of reviewList) (reviews[r.versionId] ??= []).push(r)

  return (
    <PageShell title="Plot map" description={`${project.name} · statuses update live from inventory${addon.validUntil ? ` · active until ${day(addon.validUntil)}` : ''}`} back={back}>
      <div className="space-y-4">
        {setup && setup.completed < setup.stages.length && <SetupProgress view={setup} orgId={org.id} canAct={isManager} />}
        {isAdmin && setup && !setup.stages.find((s) => s.key === 'mapped')?.completedAt && (
          <StaffDrawingAccess orgId={org.id} projectId={projectId} access={staffAccess ? { expiresAt: staffAccess.expiresAt, grantedBy: staffAccess.grantedBy } : null} />
        )}
        {isManager && (openReq || all.length === 0 || lastReq?.status === 'rejected') && !adding && (
          <MapSetupRequest orgId={org.id} projectId={projectId} canApprove={isAdmin} preview={preview}
            open={openReq ? { id: openReq.id, status: openReq.status as 'pending_review' | 'processing' | 'preview_sent', statusLabel: MAP_STATUS_LABEL[openReq.status], fileName: openReq.file_name, note: openReq.note, staffMessage: openReq.staff_message, clientMessage: openReq.client_message, createdAt: openReq.created_at } : null}
            last={lastReq && lastReq.status !== 'live' ? { status: lastReq.status as 'rejected' | 'cancelled', staffMessage: lastReq.staff_message, closedAt: lastReq.closed_at, fileName: lastReq.file_name } : null} />
        )}
        {isManager && all.length === 0 && !adding && (
          <section aria-label="Set up your map" className="surface-raised rounded-2xl border border-default bg-surface p-5">
            <h2 className="text-[15px] font-semibold text-foreground">Set up your plot map</h2>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13px] text-muted">
              <li>Upload the approved layout of this project (or one phase) as a PDF, PNG or JPG, and choose the page.</li>
              <li>Plot boundaries are drawn on it and each plot is linked to its unit in your inventory — you confirm every link.</li>
              <li>Approve and publish the map for your team, then share the buyer link when you’re ready.</li>
            </ol>
          </section>
        )}
        {(visible.length > 1 || isManager) && (
          <nav aria-label="Layouts" className="flex flex-wrap items-center gap-1.5">
            {visible.map((l) => (
              <Link key={l.id} href={`?layout=${l.id}`} aria-current={current?.id === l.id ? 'page' : undefined}
                className={cn('inline-flex min-h-9 items-center rounded-full border px-3 text-[13px]', current?.id === l.id ? 'border-brand bg-brand-light font-medium text-brand' : 'border-default text-foreground hover:bg-surface-hover')}>
                {l.name}{l.status === 'draft' && <span className="ml-1.5 text-[11px] text-muted">draft</span>}
              </Link>
            ))}
            {isManager && <Link href="?new=1" className={cn('inline-flex min-h-9 items-center rounded-full border border-dashed px-3 text-[13px]', adding ? 'border-brand text-brand' : 'border-strong text-muted hover:bg-surface-hover')}>+ Add a layout (phase)</Link>}
          </nav>
        )}
        {files && <MapDocuments orgId={org.id} orgSlug={orgSlug} projectId={projectId} layouts={all.map((l) => ({ id: l.id, name: l.name }))} documents={files.documents} versions={files.versions} canApprove={isAdmin} reviews={reviews} />}
        {isManager && <LayoutManager key={current?.id ?? 'new'} orgId={org.id} projectId={projectId} layout={current} />}
        {isManager && current && live && (
          <SatelliteAlignment key={`sat-${current.id}`} orgId={org.id} layoutId={current.id} viewBox={live.viewBox} shapes={live.geometry.shapes} plots={live.plots}
            saved={current.geoCorners} site={project.latitude != null && project.longitude != null ? { lat: Number(project.latitude), lng: Number(project.longitude) } : null} />
        )}
        {live ? (
          <><AutoRefresh seconds={30} /><PlotMap mode="team" viewBox={live.viewBox} geometry={live.geometry} plots={live.plots} showPrices unitHref={back.href} actions={canAct} image={live.image} northDeg={live.northDeg} /></>
        ) : !isManager && (
          <div className="rounded-xl border border-dashed border-default p-8 text-center text-[13px] text-muted">
            <Link href={back.href} className="inline-flex items-center gap-1 font-medium text-brand"><ArrowLeft aria-hidden className="size-3.5" /> Back to the project</Link>
            <p className="mt-2">No plot map has been published for this project yet.</p>
          </div>
        )}
      </div>
    </PageShell>
  )
}
