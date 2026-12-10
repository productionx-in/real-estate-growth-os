// app/api/whatsapp/conversations/[conversationId]/rio-brief/route.ts — Rio reads a buyer's latest WhatsApp messages and
// returns what they want, a 30-second brief for the salesperson and a reply DRAFT. Nothing is sent: the draft only fills
// the reply box and the rep reviews it. Any member who can see the conversation may ask (the same visibility as the
// inbox); matching units come from the workspace's own available inventory; per-person rate limit.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { authorizeOrgAccess } from '@/lib/auth/tenant'
import { requireModule } from '@/lib/auth/entitlements'
import { getThread } from '@/lib/dal/whatsapp-inbox'
import { resolveLeadViewer } from '@/lib/dal/viewer'
import { matchUnitsForLead, matchUnitsForRequirements, type UnitMatch } from '@/lib/dal/matching'
import { normConfig, type Requirements } from '@/lib/matching/score'
import { checkDistributedRateLimit } from '@/lib/integrations/webhooks/rate-limiter'
import { extractNeeds, needsPills, type SuggestedUnit } from '@/lib/rio/buyer-brief'
import { buyerBrief } from '@/lib/rio/buyer-brief-ai'

const Body = z.object({ orgId: z.string().uuid() }).strict()

function toRequirements(n: ReturnType<typeof extractNeeds>): Requirements {
  return {
    budget_min: null, budget_max: n.budgetMax, project_id: null,
    req_configurations: n.configuration ? [normConfig(n.configuration.replace(/\s+/g, '')) ?? ''].filter(Boolean) : [],
    req_categories: [], req_locations: n.location ? [n.location] : [], req_facing: [], req_min_area: null, req_max_area: null,
  }
}
const asUnit = (m: UnitMatch): SuggestedUnit => ({ label: m.label, project: m.projectName, price: m.price })

export async function POST(request: NextRequest, { params }: { params: Promise<{ conversationId: string }> }) {
  const { conversationId } = await params
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!z.string().uuid().safeParse(conversationId).success || !body.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const access = await authorizeOrgAccess(body.data.orgId)
  if (!access.success) return access.response
  { const gate = await requireModule(access.context.orgId, 'whatsapp'); if (gate) return gate }
  const { context } = access
  const limit = await checkDistributedRateLimit({ key: `rio:brief:${context.profile.id}`, limit: 30, windowMs: 10 * 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'Please wait a moment before asking Rio again.' }, { status: 429 })

  const thread = await getThread(body.data.orgId, conversationId, await resolveLeadViewer(body.data.orgId, context.role, context.profile.id))
  if (!thread) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 })
  // The buyer's latest words: inbound text since the last reply from us, at most six messages.
  const inbound = thread.messages.filter((m) => m.direction === 'inbound' && m.body && !/^\[[A-Z_]+\]$/.test(m.body)).slice(-6).map((m) => m.body as string)
  if (inbound.length === 0) return NextResponse.json({ error: 'There is no message from the buyer to read yet.' }, { status: 422 })

  const rules = extractNeeds(inbound.join('\n'))
  let units: SuggestedUnit[] = []
  try {
    const saved = thread.conversation.leadId ? await matchUnitsForLead(body.data.orgId, thread.conversation.leadId, 2) : { matches: [] as UnitMatch[] }
    const found = saved.matches.length ? saved : await matchUnitsForRequirements(body.data.orgId, toRequirements(rules), 2)
    units = found.matches.slice(0, 2).map(asUnit)
  } catch { units = [] }

  const out = await buyerBrief({ messages: inbound, units })
  return NextResponse.json({ pills: needsPills(out.needs), brief: out.brief, draft: out.draft, units, ai: out.ai })
}
