// POST /api/projects/import/commit — saves a reviewed draft (a sheet, or a draft Production X prepared from a setup
// request — the database refuses a PDF / picture draft any other way): creates the project (or uses an existing one) and every
// unit in one database transaction (project_import_commit, migration 20260130). Any invalid row, duplicate unit
// number or plan limit cancels the whole import. Afterwards, column titles and abbreviations the person matched by
// hand are remembered for this workspace (titles and short words only — never unit, price or buyer data).
import { NextResponse, type NextRequest } from 'next/server'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { createServiceClient } from '@/lib/supabase/server'
import { CommitBodySchema, PROJECT_IMPORT_ROLES, commitErrorMessage, reviewDraft, toCommitPayload } from '@/lib/import/project-draft'
import { saveLearned } from '@/lib/import/project-extract'
import { closeImportedRequest } from '@/lib/import/project-requests'

export async function POST(request: NextRequest) {
  const parsed = CommitBodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Some values in the draft are not valid. Check the highlighted fields.', details: parsed.error.flatten() }, { status: 400 })
  const b = parsed.data
  const auth = await authorizeOrgAccess(b.orgId, [...PROJECT_IMPORT_ROLES])
  if (!auth.success) return auth.response
  { const gate = await requireModule(b.orgId, 'projects') ?? await requireModule(b.orgId, 'inventory'); if (gate) return gate }
  if (b.mode === 'existing' && !b.projectId) return NextResponse.json({ error: 'Choose the project to add the units to.' }, { status: 400 })

  const review = reviewDraft(b.draft, { mode: b.mode })
  if (review.blocking.length) return NextResponse.json({ error: review.blocking.join(' ') }, { status: 400 })

  const db = createServiceClient()
  const { data, error } = await (db as unknown as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> })
    .rpc('project_import_commit', { p_org: b.orgId, p_actor: auth.context.profile.id, p_payload: toCommitPayload(b) })
  if (error) {
    const m = commitErrorMessage(error.message)
    if (m.status === 500) console.error('[project-import] commit failed', error.message.slice(0, 200))
    return NextResponse.json({ error: m.message, code: m.status === 402 ? 'PLAN_LIMIT' : undefined }, { status: m.status })
  }
  if (b.requestId) await closeImportedRequest(db, b.orgId, b.requestId).catch(() => {})
  await saveLearned(db, b.orgId, auth.context.profile.id, { column: b.columns, facing: b.learn?.facing, status: b.learn?.status }).catch(() => {})
  return NextResponse.json(data)
}
