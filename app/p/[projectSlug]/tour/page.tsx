// app/p/[projectSlug]/tour/page.tsx — the public 360° tour of a project. Shown only when the project's microsite is published
// AND the workspace published the tour (project_gallery.tour_public); anything else is a 404, so nothing leaks. Images are
// served through short-lived signed links; nothing here reads or exposes workspace data beyond the project's name.
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getMicrositeBySlug } from '@/lib/automation/microsite'
import { createServiceClient } from '@/lib/supabase/server'
import { getTour, sceneUrls } from '@/lib/plots/tour-server'
import { TourViewer } from '@/components/gallery/TourViewer'

export const dynamic = 'force-dynamic'
interface PageProps { params: Promise<{ projectSlug: string }> }

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { projectSlug } = await params
  const m = await getMicrositeBySlug(projectSlug)
  return m ? { title: `360° tour · ${m.title}`, robots: { index: false, follow: false } } : { title: 'Not found' }
}

export default async function PublicTourPage({ params }: PageProps) {
  const { projectSlug } = await params
  const m = await getMicrositeBySlug(projectSlug)
  if (!m) notFound()
  const db = createServiceClient()
  const { data: project } = await db.from('projects').select('org_id, name').eq('id', m.project_id).maybeSingle()
  if (!project) notFound()
  const tour = await getTour(db, project.org_id as string, m.project_id)
  if (!tour.isPublic || !tour.scenes.length) notFound()
  const scenes = await sceneUrls(db, project.org_id as string, m.project_id, tour.scenes)
  if (!scenes.length) notFound()
  return (
    <main className="mx-auto max-w-5xl space-y-4 px-4 py-6 sm:px-6">
      <h1 className="text-[22px] font-bold tracking-tight">{(project.name as string) || m.title} · 360° tour</h1>
      <TourViewer scenes={scenes} />
      <a href={`/p/${projectSlug}`} className="inline-flex min-h-11 items-center text-[14px] font-medium text-brand underline-offset-2 hover:underline">Back to the project</a>
    </main>
  )
}
