// app/api/platform/search/route.ts — the console's ⌘K search: customer workspaces (any console role), support cases
// (support readers) and, for an e-mail address, a jump to that person's account (people managers). Metadata only —
// never customer business data. MFA-verified staff session.
import { NextResponse, type NextRequest } from 'next/server'
import { authenticatePlatformAdmin, CONSOLE_ROLES } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { can, type StaffRole } from '@/lib/platform/portal'

export interface ConsoleHit { kind: 'workspace' | 'case' | 'person'; label: string; hint: string; href: string }

export async function GET(request: NextRequest) {
  const auth = await authenticatePlatformAdmin(CONSOLE_ROLES, true)
  if (!auth.success) return auth.response
  const role = auth.auth.platformUser.role as StaffRole
  const raw = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 80)
  const q = raw.replace(/[%_,()*\\]/g, ' ').trim()
  if (q.length < 2) return NextResponse.json({ hits: [] })
  const db = createServiceClient() as unknown as { from: (t: string) => any } // eslint-disable-line @typescript-eslint/no-explicit-any
  const hits: ConsoleHit[] = []
  const [orgs, cases] = await Promise.all([
    can(role, 'organisations') ? db.from('organisations').select('id, name, slug, type').or(`name.ilike.%${q}%,slug.ilike.%${q}%`).order('name').limit(8) : Promise.resolve({ data: [] }),
    can(role, 'supportRead') ? db.from('support_cases').select('id, subject, status').ilike('subject', `%${q}%`).order('updated_at', { ascending: false }).limit(6) : Promise.resolve({ data: [] }),
  ])
  for (const o of (orgs.data ?? []) as { id: string; name: string; slug: string; type: string }[]) {
    hits.push({ kind: 'workspace', label: o.name, hint: `${o.type === 'channel_partner' ? 'Agency' : 'Developer'} · ${o.slug}`, href: `/platform/organisations/${o.id}` })
  }
  for (const c of (cases.data ?? []) as { id: string; subject: string; status: string }[]) {
    hits.push({ kind: 'case', label: c.subject, hint: `Support case · ${c.status.replace(/_/g, ' ')}`, href: `/platform/support/${c.id}` })
  }
  if (can(role, 'people') && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
    hits.push({ kind: 'person', label: raw, hint: 'Find this person’s account', href: `/platform/people?email=${encodeURIComponent(raw)}` })
  }
  return NextResponse.json({ hits }, { headers: { 'Cache-Control': 'private, no-store' } })
}
