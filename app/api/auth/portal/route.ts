// app/api/auth/portal/route.ts — called right after a password sign-in with the page that was used ('staff' or
// 'client'). If the account belongs to the other page the new session is ended at once (revoked on the Auth server,
// cookies cleared) and the reason is returned for the form to show. Workspaces and the console refuse the wrong kind
// of account on every request as well (lib/auth/portal.ts), so skipping this call grants nothing.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { portalOf, portalProblem } from '@/lib/auth/portal'

export async function POST(request: NextRequest) {
  const parsed = z.object({ portal: z.enum(['staff', 'client']) }).safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 })
  const problem = portalProblem(parsed.data.portal, await portalOf(createServiceClient(), user.id))
  if (problem) {
    await supabase.auth.signOut({ scope: 'local' })
    return NextResponse.json({ error: problem.message, code: 'WRONG_PORTAL', home: problem.home }, { status: 403 })
  }
  return NextResponse.json({ ok: true })
}
