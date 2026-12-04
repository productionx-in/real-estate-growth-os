// POST /api/projects/import/extract — Import inventory: a CSV / Excel sheet becomes a project + inventory draft (no AI).
// Nothing is written to the workspace: the person reviews and edits the draft, then confirms with
// /api/projects/import/commit. PDFs and pictures are never read here — they go to Production X as a setup request
// (/api/projects/import/requests).
//   { orgId, action: 'start' }                       → { path, token } — a one-time URL to put the file in the
//                                                        private hand-over bucket (files up to 15 MB).
//   { orgId, action: 'read', path, fileName }        → the draft. The file is downloaded and deleted at once.
// Owners, admins and managers only (lib/import/project-draft.ts); the Inventory module must be on.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { createServiceClient } from '@/lib/supabase/server'
import { PROJECT_IMPORT_ROLES } from '@/lib/import/project-draft'
import { extractProjectFile, startImportUpload, takeImportUpload } from '@/lib/import/project-extract'
import { classifyImportFile } from '@/lib/import/project-files'

export const maxDuration = 60

const Body = z.discriminatedUnion('action', [
  z.object({ orgId: z.string().uuid(), action: z.literal('start') }),
  z.object({ orgId: z.string().uuid(), action: z.literal('read'), path: z.string().max(200), fileName: z.string().min(1).max(255) }),
])

export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const b = parsed.data
  const auth = await authorizeOrgAccess(b.orgId, [...PROJECT_IMPORT_ROLES])
  if (!auth.success) return auth.response
  { const gate = await requireModule(b.orgId, 'projects') ?? await requireModule(b.orgId, 'inventory'); if (gate) return gate }
  const db = createServiceClient()

  if (b.action === 'start') {
    const ticket = await startImportUpload(db, b.orgId)
    if (!ticket) return NextResponse.json({ error: 'The upload could not be started. Please try again.' }, { status: 500 })
    return NextResponse.json(ticket)
  }

  const bytes = await takeImportUpload(db, b.orgId, b.path)
  if (!bytes) return NextResponse.json({ error: 'The upload was not received, or the file is over 15 MB. Please choose the file again.' }, { status: 400 })
  const c = classifyImportFile(bytes, b.fileName)
  if (!c.ok) return NextResponse.json({ error: c.error, code: 'file' }, { status: 415 })
  if (c.kind !== 'csv' && c.kind !== 'xlsx') {
    return NextResponse.json({ error: 'PDFs and pictures are set up by Production X: send the file as a setup request.', code: 'request' }, { status: 400 })
  }
  try {
    const r = await extractProjectFile(db, { orgId: b.orgId, profileId: auth.context.profile.id, bytes, fileName: b.fileName })
    if (!r.ok) return NextResponse.json({ error: r.error, code: r.code }, { status: r.status })
    return NextResponse.json(r)
  } catch (e) {
    console.error('[project-import] extract failed', (e as Error).message.slice(0, 200))
    return NextResponse.json({ error: 'This sheet could not be read. Save it again as .xlsx or .csv and try again.' }, { status: 500 })
  }
}
