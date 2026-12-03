// app/platform/website-content/[page]/page.tsx — edit one page's words: the draft if there is one, else what is live
// (else the built-in copy), with its version history. Read-only for sales managers and auditors.
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import { getConsoleAccess } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { can, type Actor, type Db, type StaffRole } from '@/lib/platform/portal'
import { getPage } from '@/lib/dal/site-content'
import { PAGE_LABEL, PAGE_PATH, isPageKey } from '@/lib/site-content/schema'
import { resolveContent } from '@/lib/site-content/load'
import { PageHeader } from '@/components/platform/ConsoleUI'
import { SiteContentEditor } from '@/components/platform/site-content/SiteContentEditor'

export const metadata: Metadata = { title: 'Website content' }
export const dynamic = 'force-dynamic'

export default async function EditWebsiteContentPage({ params }: { params: Promise<{ page: string }> }) {
  const { page } = await params
  if (!isPageKey(page)) notFound()
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  const role = access.role as StaffRole
  if (!can(role, 'siteContentView')) notFound()
  const actor: Actor = { userId: access.userId, role }
  const state = await getPage(createServiceClient() as unknown as Db, actor, page)
  if (!state) notFound()
  const content = resolveContent(page, state.draftContent ?? state.publishedContent)

  return (
    <div className="space-y-5">
      <Link href="/platform/website-content" className="inline-flex items-center gap-1 text-[13px] font-medium text-muted hover:text-foreground"><ChevronLeft aria-hidden className="size-4" /> Website content</Link>
      <PageHeader title={PAGE_LABEL[page]} description={page === 'global' ? 'Shown on every public page.' : <>Live at <a className="font-mono text-[12px] text-brand hover:underline" href={PAGE_PATH[page]} target="_blank" rel="noopener noreferrer">{PAGE_PATH[page]}</a></>} />
      <SiteContentEditor page={page} initial={content} draftId={state.draft?.id ?? null} published={state.published} draft={state.draft}
        history={state.history} canEdit={can(role, 'siteContent')} />
    </div>
  )
}
