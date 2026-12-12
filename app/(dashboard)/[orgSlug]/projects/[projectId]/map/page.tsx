// app/(dashboard)/[orgSlug]/projects/[projectId]/map/page.tsx — the project's Interactive Plot Map (paid add-on,
// activated per project: lib/plots/addons.ts). Add-on states first:
//   not activated → what it is, and "Request activation" for owners/admins;   pending → request recorded;
//   suspended / expired → the status and reason; nothing of the feature is served (maps are kept).
// Active: four steps, nothing else — 1 Upload blueprint → 2 RE team building → 3 Review & approve → 4 Live.
// Drawing, versions, review and alignment are the RE team's work in Console; the workspace sends the file, approves
// the preview, then uses the live map (search, filters, public link) and asks for help through Support / Manage.
// Everyone on the team sees published maps; owners, admins and managers send, approve (owners/admins) and share.
import { TowerView } from '@/components/plots/TowerView'
import { listFloorPlans, listTowerUnits } from '@/lib/dal/tower-view'
import { buildTowers } from '@/lib/plots/towers'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, MapPinned } from 'lucide-react'
import { PageShell } from '@/components/layout/PageShell'
import { getVerifiedWorkspace } from '@/lib/dal/workspace'
import { getModules } from '@/lib/auth/entitlements'
import { ADDONS, STATE_INFO, getProjectAddon } from '@/lib/plots/addons'
import { RequestActivationButton } from '@/components/plots/RequestActivationButton'
import { Alert, Badge, EmptyState } from '@/components/ui'
import { getLiveLayout, listLayouts } from '@/lib/dal/plot-layouts'
import { createServiceClient } from '@/lib/supabase/server'
import { PlotMap } from '@/components/plots/PlotMap'
import { AutoRefresh } from '@/components/plots/AutoRefresh'
import { SatelliteAlignment } from '@/components/plots/SatelliteAlignment'
import { cn } from '@/lib/utils/cn'
import { MapSetupRequest } from '@/components/plots/MapSetupRequest'
import { MAP_OPEN, MAP_STATUS_LABEL, getMapRequest, mapPreview, projectMapRequests } from '@/lib/plots/map-requests'
import { TICKET_STATUS_LABEL, projectMapTickets } from '@/lib/plots/map-tickets'
import { MapStepper, type MapStep } from '@/components/plots/MapStepper'
import { LiveMapPanel } from '@/components/plots/LiveMapPanel'
import { GalleryAdmin } from '@/components/gallery/GalleryAdmin'
import { GalleryViewer } from '@/components/gallery/GalleryViewer'
import { aerialUrls, galleryVisible, getGallerySettings } from '@/lib/plots/gallery-server'
import { TypologyAdmin } from '@/components/gallery/TypologyAdmin'
import { FloorViewer, type ViewerFloor } from '@/components/gallery/FloorViewer'
import { TurntableViewer } from '@/components/gallery/TurntableViewer'
import { TourViewer } from '@/components/gallery/TourViewer'
import { TourAdmin } from '@/components/gallery/TourAdmin'
import { listLandmarks } from '@/lib/dal/landmarks'
import { getTour, sceneUrls } from '@/lib/plots/tour-server'
import { getMicrositeByProject } from '@/lib/automation/microsite'
import { listPacks, planUrls, turntableUrls } from '@/lib/plots/typology-server'

export const metadata: Metadata = { title: 'Plot map' }
export const dynamic = 'force-dynamic'

export default async function ProjectMapPage({ params, searchParams }: {
  params: Promise<{ orgSlug: string; projectId: string }>
  searchParams: Promise<{ layout?: string; new?: string; view?: string }>
}) {
  const { orgSlug, projectId } = await params
  const { layout: wanted, new: adding, view } = await searchParams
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
  // Only published maps are shown — to everyone. Drafts are set-up work for the RE team (Console), not page clutter.
  // Tower floor plans (20260140) are layers of the Tower view, not maps of their own.
  const floorPlans = await listFloorPlans(org.id, projectId)
  const floorPlanLayouts = new Set(floorPlans.map((p) => p.layoutId))
  const visible = all.filter((l) => l.status === 'published' && !floorPlanLayouts.has(l.id))
  const towerSet = buildTowers(await listTowerUnits(org.id, projectId, true))
  // Paused by the RE team (20260138): hidden from buyers and partners; the team is told why and that nothing is lost.
  const paused = all.filter((l) => (l.status as string) === 'paused')
  const current = visible.find((l) => l.id === wanted) ?? visible[0] ?? null
  const live = current ? await getLiveLayout(org.id, current.id) : null
  // Saved landmarks (free place search for the satellite alignment tool; owners and admins only).
  const landmarkPlaces = isAdmin && current ? (await listLandmarks(org.id, projectId)).map((l) => ({ id: l.id, name: l.name, lat: l.lat, lng: l.lng })) : []
  const db = createServiceClient()
  // Virtual Sales Gallery (20260142): an optional tab beside the Interactive Plot Map, shown when the workspace switched it
  // on for this project or an aerial exists. The plot map stays the default view.
  const gallery = await getGallerySettings(db, org.id, projectId)
  const hasGallery = galleryVisible(gallery) && !!live
  const showGallery = hasGallery && view === 'gallery'
  const aerial = showGallery ? await aerialUrls(db, org.id, projectId, gallery) : null
  // Typology packs (20260143): unit-type plans with floor tabs and Room Specifications, shown under the aerial.
  const packs = showGallery ? await listPacks(db, org.id, projectId) : []
  // 360° tour (20260144): scenes signed for the team view; the public page is /p/<slug>/tour once published.
  const tour = showGallery ? await getTour(db, org.id, projectId) : null
  const tourScenes = tour ? await sceneUrls(db, org.id, projectId, tour.scenes) : []
  const tourSlug = showGallery && tour?.isPublic ? (await getMicrositeByProject(projectId))?.slug ?? null : null
  const packFloors = new Map<string, ViewerFloor[]>()
  const packTurns = new Map<string, string[]>()
  let adminUnits: { id: string; unitNumber: string; visualTypeId: string | null }[] = []
  if (showGallery) {
    let signed = 0 // sign at most 30 floor plans per page view (10-minute links)
    for (const p of packs) {
      const floors: ViewerFloor[] = []
      for (const f of p.floors) {
        const plan = signed < 30 && f.plan ? await planUrls(db, org.id, projectId, f.plan) : null
        if (plan) signed++
        floors.push({ id: f.id, label: f.label, plan, rooms: f.rooms })
      }
      packFloors.set(p.id, floors)
    }
    for (const p of packs) {
      if (p.viewMode !== 'turntable') continue
      const urls = await turntableUrls(db, org.id, projectId, p.framesPrefix, p.frameCount)
      if (urls) packTurns.set(p.id, urls)
    }
    if (isManager) {
      const { data: us } = await db.from('inventory_items').select('id, unit_number, visual_type_id').eq('org_id', org.id).eq('project_id', projectId).order('unit_number').limit(2000)
      adminUnits = (us ?? []).map((u) => ({ id: u.id as string, unitNumber: String(u.unit_number), visualTypeId: (u.visual_type_id as string | null) ?? null }))
    }
  }
  // Managed set-up (20260132): the project's open request, the last closed one, and the preview when it is waiting.
  const requests = isManager ? await projectMapRequests(db as never, org.id, projectId, 3) : []
  const openReq = requests.find((r) => MAP_OPEN.includes(r.status)) ?? null
  const lastReq = openReq ? null : requests[0] ?? null
  const preview = openReq?.status === 'preview_sent' ? await getMapRequest(db as never, openReq.id, org.id).then((r) => r ? mapPreview(db as never, org.id, r) : null) : null
  const tickets = isManager && current ? (await projectMapTickets(db as never, org.id, projectId, 10)).filter((t) => t.layout_id === current.id) : []
  // The four steps: 1 upload → 2 RE team building → 3 review & approve → 4 live. A live map always shows; a request
  // for another phase (or a re-done map) runs beside it.
  const step: MapStep = live ? 4 : openReq?.status === 'preview_sent' ? 3 : openReq ? 2 : 1
  const showRequest = isManager && (!!openReq || !live || (!!adding && !openReq))

  return (
    <PageShell title="Plot map" description={`${project.name} · statuses update live from inventory${addon.validUntil ? ` · active until ${day(addon.validUntil)}` : ''}`} back={back}>
      <div className="space-y-4">
        {towerSet.towers.length > 0 && <TowerView towers={towerSet.towers} floorPlans={floorPlans} canAct={canAct} showPrices unitHref={back.href} />}
        {(isManager || live) && <MapStepper step={step} />}
        {hasGallery && (
          <nav aria-label="Map views" className="flex flex-wrap items-center gap-1.5">
            {[{ id: 'map', label: 'Interactive Plot Map', href: current ? `?layout=${current.id}` : '?' }, { id: 'gallery', label: 'Virtual Sales Gallery', href: `?view=gallery${current ? `&layout=${current.id}` : ''}` }].map((t) => {
              const on = (t.id === 'gallery') === showGallery
              return (
                <Link key={t.id} href={t.href} aria-current={on ? 'page' : undefined}
                  className={cn('inline-flex min-h-9 items-center rounded-full border px-3 text-[13px]', on ? 'border-brand bg-brand-light font-medium text-brand' : 'border-default text-foreground hover:bg-surface-hover')}>
                  {t.label}
                </Link>
              )
            })}
          </nav>
        )}
        {isManager && paused.length > 0 && (
          <Alert tone="warning" title={paused.length === 1 ? `${paused[0].name} is paused` : `${paused.length} maps are paused`}>
            The RE team paused {paused.length === 1 ? 'this map' : 'these maps'}: buyer, partner and quote links show nothing until it is resumed. Plots, links and versions are kept.
          </Alert>
        )}
        {showRequest && (
          <MapSetupRequest orgId={org.id} projectId={projectId} canApprove={isAdmin} preview={preview}
            open={openReq ? { id: openReq.id, status: openReq.status as 'pending_review' | 'processing' | 'preview_sent', statusLabel: MAP_STATUS_LABEL[openReq.status], fileName: openReq.file_name, note: openReq.note, staffMessage: openReq.staff_message, clientMessage: openReq.client_message, createdAt: openReq.created_at } : null}
            last={lastReq && lastReq.status !== 'live' ? { status: lastReq.status as 'rejected' | 'cancelled', staffMessage: lastReq.staff_message, closedAt: lastReq.closed_at, fileName: lastReq.file_name } : null} />
        )}
        {visible.length > 1 && (
          <nav aria-label="Maps" className="flex flex-wrap items-center gap-1.5">
            {visible.map((l) => (
              <Link key={l.id} href={`?layout=${l.id}`} aria-current={current?.id === l.id ? 'page' : undefined}
                className={cn('inline-flex min-h-9 items-center rounded-full border px-3 text-[13px]', current?.id === l.id ? 'border-brand bg-brand-light font-medium text-brand' : 'border-default text-foreground hover:bg-surface-hover')}>
                {l.name}
              </Link>
            ))}
          </nav>
        )}
        {isManager && current && live && (
          <LiveMapPanel orgId={org.id} projectId={projectId} layout={current} onAddPhase={openReq ? null : '?new=1'}
            tickets={tickets.map((t) => ({ id: t.id, kind: t.kind, status: t.status, statusLabel: TICKET_STATUS_LABEL[t.status], message: t.message, staffReply: t.staff_reply, createdAt: t.created_at }))}
            satellite={isAdmin ? (
              <details className="rounded-xl border border-default px-3 py-2 text-[13px]">
                <summary className="flex min-h-9 cursor-pointer items-center font-medium">Pin to the satellite map</summary>
                <div className="pt-2">
                  <SatelliteAlignment key={`sat-${current.id}`} orgId={org.id} layoutId={current.id} viewBox={live.viewBox} shapes={live.geometry.shapes} plots={live.plots}
                    saved={current.satelliteCorners} savedOpacity={current.satelliteOpacity} landmarks={landmarkPlaces}
                    site={project.latitude != null && project.longitude != null ? { lat: Number(project.latitude), lng: Number(project.longitude) } : null} />
                </div>
              </details>
            ) : undefined} />
        )}
        {showGallery && live ? (
          <>
            <AutoRefresh seconds={120} />
            {isManager && <GalleryAdmin orgId={org.id} projectId={projectId} enabled={gallery.enabled} hasAerial={!!gallery.aerial} />}
            {!aerial && !live.image && (
              <Alert tone="info" title="No aerial yet">{isManager ? 'Upload a 3D aerial above, or the gallery shows your plot map as it is.' : 'The aerial for this project has not been added yet.'}</Alert>
            )}
            {(aerial || live.image) && (
              <GalleryViewer mode="team" viewBox={live.viewBox} geometry={live.geometry} plots={live.plots} showPrices unitHref={back.href} actions={canAct} northDeg={live.northDeg}
                image={aerial ? { href: aerial.desktop, mobileHref: aerial.mobile, width: live.image?.width ?? aerial.width, height: live.image?.height ?? aerial.height } : { href: live.image!.href, width: live.image!.width, height: live.image!.height }} />
            )}
            {packs.filter((p) => packTurns.has(p.id)).map((p) => <TurntableViewer key={`t-${p.id}`} name={p.name} frames={packTurns.get(p.id)!} />)}
            {packs.filter((p) => p.floors.length).map((p) => <FloorViewer key={p.id} name={p.name} floors={packFloors.get(p.id) ?? []} />)}
            {isManager && <TypologyAdmin orgId={org.id} projectId={projectId} packs={packs} units={adminUnits} plans={Object.fromEntries([...packFloors.values()].flat().filter((f) => f.plan).map((f) => [f.id, { url: f.plan!.mobile, width: f.plan!.width, height: f.plan!.height }]))} />}
            {tourScenes.length > 0 && <TourViewer scenes={tourScenes} />}
            {isManager && tour && <TourAdmin orgId={org.id} projectId={projectId} scenes={tour.scenes.map((t) => ({ id: t.id, name: t.name }))} isPublic={tour.isPublic} publicUrl={tourSlug ? `/p/${tourSlug}/tour` : null} />}
          </>
        ) : live ? (
          <><AutoRefresh seconds={120} /><PlotMap mode="team" viewBox={live.viewBox} geometry={live.geometry} plots={live.plots} showPrices unitHref={back.href} actions={canAct} image={live.image} northDeg={live.northDeg}
            satellite={current?.satelliteCorners ? { corners: current.satelliteCorners, opacity: current.satelliteOpacity } : undefined} />
            {isManager && !hasGallery && (
              <details className="rounded-xl border border-default px-3 py-2 text-[13px]">
                <summary className="flex min-h-9 cursor-pointer items-center font-medium">Virtual Sales Gallery (optional)</summary>
                <div className="pt-2"><GalleryAdmin orgId={org.id} projectId={projectId} enabled={gallery.enabled} hasAerial={!!gallery.aerial} /></div>
              </details>
            )}</>
        ) : !isManager && towerSet.towers.length === 0 && (
          <div className="rounded-xl border border-dashed border-default">
            <EmptyState icon={MapPinned} title="No plot map published yet" description="When the layout is approved and published, the live map for this project appears here."
              action={<Link href={back.href} className="inline-flex items-center gap-1 text-[13px] font-medium text-brand"><ArrowLeft aria-hidden className="size-3.5" /> Back to the project</Link>} />
          </div>
        )}
      </div>
    </PageShell>
  )
}
