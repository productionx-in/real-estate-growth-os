// app/platform/website-content/page.tsx — Console → Website content: the public pages whose words can be edited, each
// with what is live and whether a draft is waiting. Platform Owner and platform admins edit and publish; sales
// managers and auditors can read. Writes go through /api/platform/site-content (lib/dal/site-content.ts).
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight, ExternalLink } from 'lucide-react'
import { getConsoleAccess } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { can, type Actor, type Db, type StaffRole } from '@/lib/platform/portal'
import { listPages } from '@/lib/dal/site-content'
import { PAGE_HINT, PAGE_LABEL, PAGE_PATH } from '@/lib/site-content/schema'
import { PageHeader } from '@/components/platform/ConsoleUI'
import { Badge } from '@/components/ui'

export const metadata: Metadata = { title: 'Website content' }
export const dynamic = 'force-dynamic'

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—')

export default async function WebsiteContentPage() {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  const role = access.role as StaffRole
  if (!can(role, 'siteContentView')) notFound()
  const actor: Actor = { userId: access.userId, role }
  const pages = (await listPages(createServiceClient() as unknown as Db, actor)) ?? []
  const canEdit = can(role, 'siteContent')

  return (
    <div className="space-y-5">
      <PageHeader title="Website content"
        description={<>The words on the public website. Edit a page, save a draft, preview it as visitors will see it, then publish. Every version is kept, and any earlier one can be restored. Plans and prices are in <Link href="/platform/pricing" className="font-medium text-brand hover:underline">Pricing</Link>.</>} />
      {!canEdit && <p className="rounded-xl border border-default bg-surface-muted px-4 py-3 text-[13px] text-muted">You can read drafts and history. Only the Platform Owner and platform admins can edit and publish.</p>}
      <ul className="grid gap-4 md:grid-cols-2" aria-label="Pages">
        {pages.map((p) => (
          <li key={p.page} className="surface-raised flex flex-col rounded-2xl border border-default bg-surface p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[16px] font-semibold text-foreground">{PAGE_LABEL[p.page]}</h2>
              {p.draft ? <Badge tone="warning">Draft not published</Badge> : <Badge tone="success">Up to date</Badge>}
            </div>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">{PAGE_HINT[p.page]}</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
              <dt className="text-subtle">Live</dt>
              <dd className="tabular-nums text-foreground">{p.published ? <>v{p.published.version} · {when(p.published.publishedAt)}{p.published.publishedBy ? ` · ${p.published.publishedBy}` : ''}</> : 'Built-in copy'}</dd>
              {p.draft && <><dt className="text-subtle">Draft</dt><dd className="tabular-nums text-foreground">saved {when(p.draft.updatedAt)}{p.draft.createdBy ? ` · ${p.draft.createdBy}` : ''}</dd></>}
            </dl>
            <div className="mt-4 flex flex-wrap items-center gap-2 pt-1">
              <Link href={`/platform/website-content/${p.page}`} className="btn-primary inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-brand px-3 text-[13px] font-semibold text-brand-foreground hover:bg-brand-hover">
                {canEdit ? 'Edit' : 'View'} <ArrowRight aria-hidden className="size-3.5" />
              </Link>
              <a href={PAGE_PATH[p.page]} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-brand hover:bg-brand-light">
                View live <ExternalLink aria-hidden className="size-3.5" />
              </a>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
