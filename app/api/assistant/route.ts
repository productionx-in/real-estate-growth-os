// app/api/assistant/route.ts — Rio's answers. Public (the website uses it), so: validated input, short
// conversations, per-IP rate limit, and no customer data in the prompt. Inside a workspace the server checks the
// caller is an active member of that workspace and reads their role; the browser's claim is never trusted. Without a
// verified membership the conversation is treated as a website one (no workspace links, no role). Whichever AI provider is configured answers
// (lib/support/providers.ts); with none, or if all fail, the offline guide answers. Every turn is stored, redacted,
// for research and training (lib/support/memory.ts).
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { askRio, moduleOf, type HandoffChoice, type RioMeta, type RioViewer } from '@/lib/support/ai'
import { authenticateCaller } from '@/lib/auth/tenant'
import { isActiveMembership } from '@/lib/auth/permissions'
import type { MemberRole } from '@/types/database'
import { answer as offlineAnswer } from '@/lib/support/guide'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'
import { createServiceClient } from '@/lib/supabase/server'
import { saveRioCallback } from '@/lib/support/prospect'
import { rememberTurn } from '@/lib/support/memory'

const Body = z.object({
  conversationId: z.string().uuid(),
  context: z.enum(['website', 'auth', 'workspace']),
  path: z.string().max(200).regex(/^\/[\w\-/]*$/),
  orgSlug: z.string().regex(/^[a-z0-9-]{1,80}$/).optional(),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1).max(800) })).min(1).max(12),
})

const OFFLINE_HANDOFF = {
  workspace: 'Let me get the right person from our team on this — the quickest way is below.',
  other: 'That one’s best answered by our team — they can walk you through it on a quick call:',
}

export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success || parsed.data.messages.at(-1)?.role !== 'user') return NextResponse.json({ error: 'bad_request' }, { status: 400 })
  const b = parsed.data

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  const limit = await checkDistributedRateLimit({ key: `rio:ip:${ip}`, limit: 30, windowMs: 10 * 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'rate_limited' }, { status: 429 })

  const db = createServiceClient() as unknown as Parameters<typeof rememberTurn>[0]
  const question = b.messages.at(-1)!.text
  const scope = await workspaceScope(b.context, b.orgSlug)
  const context = scope ? 'workspace' as const : b.context === 'workspace' ? 'website' as const : b.context
  const orgSlug = scope?.orgSlug
  const viewer: RioViewer | undefined = scope ? { role: scope.role, orgType: scope.orgType, module: moduleOf(b.path, scope.orgSlug) } : undefined
  let answer: string, links: { label: string; href: string }[], handoff: boolean, handoffKind: HandoffChoice = 'none', source: 'ai' | 'offline', meta: RioMeta | null = null
  let callbackSaved = false
  try {
    const ai = await askRio({ context, path: b.path, orgSlug, viewer, history: b.messages })
    ;({ answer, links, handoff, handoffKind } = ai.reply); meta = ai.meta; source = 'ai'
    if (ai.reply.callback) {
      // A visitor asked to be called back: a few per address per day, straight into the Sales pipeline.
      const cb = await checkDistributedRateLimit({ key: `rio-callback:ip:${ip}`, limit: 3, windowMs: 86_400_000 })
      if (cb.allowed) callbackSaved = await saveRioCallback(db, ai.reply.callback)
    }
  } catch {
    // No provider configured, or every provider failed: the offline guide answers.
    const a = offlineAnswer(question, context, orgSlug, scope?.role)
    answer = a?.text ?? OFFLINE_HANDOFF[context === 'workspace' ? 'workspace' : 'other']
    links = a?.links ?? []; source = 'offline'
    handoffKind = !a ? 'product_support' : a.handoff === 'expert' ? 'real_estate_expert' : a.handoff === 'product' ? 'product_support' : 'none'
    handoff = handoffKind !== 'none'
  }

  const messageId = await rememberTurn(db, { conversationId: b.conversationId, context, orgSlug, path: b.path, question, answer, links, handoff, source, meta, callbackSaved })
  return NextResponse.json({ answer, links, handoff, handoffKind, callbackSaved, source, messageId })
}

/** The caller's verified workspace: signed in, an active member of `orgSlug`, with their role. Otherwise null. */
async function workspaceScope(context: string, orgSlug?: string): Promise<{ orgSlug: string; role: MemberRole; orgType: 'developer' | 'channel_partner' } | null> {
  if (context !== 'workspace' || !orgSlug) return null
  const caller = await authenticateCaller().catch(() => null)
  if (!caller?.success) return null
  const db = createServiceClient()
  const { data: org } = await db.from('organisations').select('id, type').eq('slug', orgSlug).maybeSingle()
  if (!org) return null
  const { data: m } = await db.from('org_members').select('role, status').eq('org_id', org.id).eq('profile_id', caller.auth.profile.id).eq('status', 'active').maybeSingle()
  if (!m || !isActiveMembership(m.status as string)) return null
  return { orgSlug, role: m.role as MemberRole, orgType: org.type === 'channel_partner' ? 'channel_partner' : 'developer' }
}
