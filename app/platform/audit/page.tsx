// app/platform/audit/page.tsx — what platform staff did (provisioning, state changes, support access). Read-only.
// Filter by person, action and dates; 50 per page; details as readable pairs; CSV export with the same filters.
import type { Metadata } from 'next'
import Link from 'next/link'
import { Fragment } from 'react'
import { notFound } from 'next/navigation'
import { Download } from 'lucide-react'
import { getConsoleAccess, PLATFORM_AUDIT_READERS } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { AUDIT_PAGE_SIZE, auditDetails, cleanAuditFilters, readAuditLog } from '@/lib/platform/audit-log'
import { Button, Card, Input, Select, buttonVariants } from '@/components/ui'
import { PageHeader } from '@/components/platform/ConsoleUI'

export const metadata: Metadata = { title: 'Platform audit log' }
export const dynamic = 'force-dynamic'

export default async function PlatformAuditPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  if (!PLATFORM_AUDIT_READERS.includes(access.role)) notFound()

  const f = cleanAuditFilters(await searchParams)
  const service = createServiceClient()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [{ rows, total }, { data: staff }] = await Promise.all([readAuditLog(service as any, f), service.from('platform_users').select('user_id')])
  const staffIds = (staff ?? []).map((s) => s.user_id as string)
  const { data: staffProfiles } = staffIds.length ? await service.from('profiles').select('auth_user_id, full_name').in('auth_user_id', staffIds) : { data: [] }
  const when = (iso: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso))
  const pages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE))
  const query = (over: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries({ actor: f.actor, action: f.action, from: f.from, to: f.to, page: f.page, ...over })) if (v !== undefined && v !== '' && !(k === 'page' && v === 1)) p.set(k, String(v))
    return p.toString()
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Platform audit log" description={`${total.toLocaleString('en-IN')} matching action${total === 1 ? '' : 's'} by RE staff. Entries cannot be edited or deleted.`}
        actions={<a href={`/api/platform/audit?${query({ page: undefined })}`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}><Download aria-hidden /> Export CSV</a>} />
      <form className="grid gap-2 sm:grid-cols-[1fr_1fr_150px_150px_auto] sm:items-end">
        <label className="grid gap-1 text-[12px] text-muted">Person
          <Select name="actor" defaultValue={f.actor ?? ''}>
            <option value="">Anyone</option>
            {(staffProfiles ?? []).map((p) => <option key={p.auth_user_id} value={p.auth_user_id}>{p.full_name}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-[12px] text-muted">Action starts with
          <Input name="action" defaultValue={f.action ?? ''} placeholder="e.g. staff. or organisation." />
        </label>
        <label className="grid gap-1 text-[12px] text-muted">From<Input type="date" name="from" defaultValue={f.from ?? ''} /></label>
        <label className="grid gap-1 text-[12px] text-muted">To<Input type="date" name="to" defaultValue={f.to ?? ''} /></label>
        <div className="flex gap-2"><Button type="submit" size="sm">Filter</Button><Link href="/platform/audit" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>Clear</Link></div>
      </form>
      <Card className="overflow-x-auto rounded-2xl">
        <table className="data-table w-full min-w-[760px] text-[12px]">
          <thead>
            <tr className="border-b border-default text-left text-muted">
              <th scope="col" className="px-4 py-2.5 font-medium">When</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Who</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Action</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Target</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-muted">No actions match these filters.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-default align-top last:border-0">
                <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-muted">{when(r.created_at)}</td>
                <td className="px-3 py-2.5">{r.actorName} <span className="text-subtle">· {r.actor_role}</span></td>
                <td className="px-3 py-2.5 font-medium">{r.action}</td>
                <td className="px-3 py-2.5 text-muted">{r.target_entity_type} <span className="font-mono text-[11px]">{String(r.target_entity_id ?? '').slice(0, 8)}</span></td>
                <td className="max-w-md px-4 py-2.5 text-muted">
                  <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
                    {auditDetails(r.metadata).map(([k, v]) => (<Fragment key={k}><dt className="text-subtle">{k}</dt><dd className="break-words text-foreground">{v}</dd></Fragment>))}
                  </dl>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between text-[13px]">
          <span className="text-muted">Page {f.page} of {pages}</span>
          <span className="flex gap-2">
            {(f.page ?? 1) > 1 && <Link href={`/platform/audit?${query({ page: (f.page ?? 1) - 1 })}`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>Previous</Link>}
            {(f.page ?? 1) < pages && <Link href={`/platform/audit?${query({ page: (f.page ?? 1) + 1 })}`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>Next</Link>}
          </span>
        </nav>
      )}
    </div>
  )
}
