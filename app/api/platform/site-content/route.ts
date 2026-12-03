// app/api/platform/site-content/route.ts — Console → Website content (MFA-verified staff session). Save a draft,
// discard it, publish it, or restore an earlier version. Platform Owner and platform admins only; lib/dal/site-content.ts
// checks the role again, validates the content (lib/site-content/schema.ts) and writes the platform audit log.
// Publishing and restoring refresh the cached page.
import { NextResponse, type NextRequest } from 'next/server'
import { revalidatePath, revalidateTag } from 'next/cache'
import { z } from 'zod'
import { staffActor } from '@/lib/platform/route-auth'
import { discardDraft, publish, rollback, saveDraft } from '@/lib/dal/site-content'
import { PAGE_KEYS, PAGE_PATH, type PageKey } from '@/lib/site-content/schema'
import { siteContentTag } from '@/lib/site-content/load'

const page = z.enum(PAGE_KEYS)
const note = z.string().trim().max(200).nullable().optional().transform((v) => v || null)
const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('saveDraft'), page, content: z.unknown(), note }),
  z.object({ action: z.literal('discardDraft'), page }),
  z.object({ action: z.literal('publish'), page, draftId: z.string().uuid().nullable().optional() }),
  z.object({ action: z.literal('rollback'), page, version: z.number().int().positive(), note }),
])

function refresh(p: PageKey) {
  revalidateTag(siteContentTag(p), 'max')
  // The header, footer and announcement are on every public page.
  if (p === 'global') revalidatePath('/', 'layout')
  else revalidatePath(PAGE_PATH[p])
}

export async function POST(request: NextRequest) {
  const parsed = Action.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  const a = await staffActor('siteContent')
  if (!a.success) return a.response
  const b = parsed.data
  const r = b.action === 'saveDraft' ? await saveDraft(a.db, a.actor, b.page, b.content, b.note)
    : b.action === 'discardDraft' ? await discardDraft(a.db, a.actor, b.page)
    : b.action === 'publish' ? await publish(a.db, a.actor, b.page, b.draftId ?? null)
    : await rollback(a.db, a.actor, b.page, b.version, b.note)
  if (!r.success) return NextResponse.json({ error: r.error, problems: (r as { problems?: unknown }).problems ?? [] }, { status: r.status })
  if (b.action === 'publish' || b.action === 'rollback') refresh(b.page)
  return NextResponse.json({ ok: true, data: r.data })
}
