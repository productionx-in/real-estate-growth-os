// POST /api/projects/import/requests — Import inventory: send a PDF brochure / rate card or a layout / price-sheet
// picture to Production X as a setup request. The file was put in the hand-over area with a one-time URL
// (/api/projects/import/extract, action 'start'); it is checked (type, size, pages) and stored privately, but not read
// — no AI runs until Production X prepares the draft. Owners, admins and managers only; one open request per project.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { createServiceClient } from '@/lib/supabase/server'
import { PROJECT_IMPORT_ROLES } from '@/lib/import/project-draft'
import { submitImportRequest } from '@/lib/import/project-requests'

export const maxDuration = 60

const Body = z.object({
  orgId: z.string().uuid(),
  path: z.string().max(200),
  fileName: z.string().min(1).max(255),
  projectId: z.string().uuid().nullable(),
  note: z.string().max(1000).nullable().optional(),
}).strict()

export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const b = parsed.data
  const auth = await authorizeOrgAccess(b.orgId, [...PROJECT_IMPORT_ROLES])
  if (!auth.success) return auth.response
  { const gate = await requireModule(b.orgId, 'projects') ?? await requireModule(b.orgId, 'inventory'); if (gate) return gate }
  const r = await submitImportRequest(createServiceClient(), { orgId: b.orgId, profileId: auth.context.profile.id, path: b.path, fileName: b.fileName, projectId: b.projectId, note: b.note ?? null })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ id: r.id })
}
