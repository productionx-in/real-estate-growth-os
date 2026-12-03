// app/api/settings/export/route.ts — Settings → Data export: the owner downloads a full backup of the workspace
// (ZIP of CSV + JSON, lib/export/workspace.ts). Owner only (checked here, on the server), three per day per
// workspace, every export in the audit log. The file sits in a private bucket; the link expires in 10 minutes.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { canExportWorkspace } from '@/lib/auth/permissions'
import { auditMember } from '@/lib/dal/org-audit'
import { buildWorkspaceBackup } from '@/lib/dal/workspace-export'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'

export const maxDuration = 300
const Body = z.object({ orgId: z.string().uuid() }).strict()

export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const { orgId } = parsed.data
  const access = await authorizeOrgAccess(orgId, ['owner'])
  if (!access.success) return access.response
  if (!canExportWorkspace(access.context.role)) return NextResponse.json({ error: 'Only the workspace owner can export everything.' }, { status: 403 })
  const limit = await checkDistributedRateLimit({ key: `workspace-export:${orgId}`, limit: 3, windowMs: 86_400_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'You can export the workspace three times a day. Please try again tomorrow.' }, { status: 429 })

  const result = await buildWorkspaceBackup(orgId)
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 500 })
  await auditMember(request, access.context, orgId, 'workspace.exported', { type: 'organisation', id: orgId }, {
    bytes: result.bytes, tables: result.counts.map((c) => ({ file: c.file, rows: c.rows })),
  })
  return NextResponse.json({ url: result.url, bytes: result.bytes, counts: result.counts }, { headers: { 'Cache-Control': 'no-store' } })
}
