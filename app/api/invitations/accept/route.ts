// app/api/invitations/accept/route.ts
import { announce } from '@/lib/notifications/announce'
import { NextResponse, type NextRequest } from 'next/server'
import { authenticateCaller } from '@/lib/auth/tenant'
import { acceptEmployeeInvitation } from '@/lib/dal/invitations'
import { recordOrgAudit, requestOrigin } from '@/lib/dal/org-audit'
import { z } from 'zod'

const AcceptSchema = z.object({
  token: z.string().min(10, 'Invalid token'),
})

export async function POST(request: NextRequest) {
  try {
    const authResult = await authenticateCaller()
    if (!authResult.success) {
      return authResult.response
    }

    const { auth } = authResult

    const body = await request.json()
    const parsed = AcceptSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid invitation token parameter' }, { status: 400 })
    }

    const result = await acceptEmployeeInvitation(parsed.data.token, auth.profile.id, auth.user.id)
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: result.status ?? 400 })
    }

    if (result.orgId) {
      await recordOrgAudit({
        orgId: result.orgId,
        action: 'invitation.accepted',
        actorUserId: auth.user.id,
        actorProfileId: auth.profile.id,
        actorLabel: auth.profile.full_name,
        targetType: 'invitation',
        targetId: result.invitationId,
        metadata: { role: result.role },
        ...requestOrigin(request),
      })
      // The workspace's owners and admins hear that the person joined (bell, push and e-mail); the person gets their
      // own welcome e-mail from the hourly lifecycle job.
      const name = auth.profile.full_name?.trim() || 'A new teammate'
      await announce({
        orgId: result.orgId, to: 'admins', key: `member_added:${result.invitationId ?? auth.profile.id}`,
        notification: { type: 'team', title: `${name} joined your team`, body: `As ${String(result.role ?? 'member').replace('_', ' ')}. Add them to a team so leads reach them.`, path: (slug) => `/${slug}/team` },
        email: { kind: 'member_added', args: (orgName, slug) => ({ orgName, name, role: String(result.role ?? 'member'), urlPath: `/${slug}/team` }) },
      })
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Successfully joined organisation workspace.',
        orgSlug: result.orgSlug,
      },
      { status: 200 }
    )
  } catch (err) {
    console.error('Error accepting invitation:', err)
    return NextResponse.json({ error: 'Failed to accept invitation' }, { status: 500 })
  }
}
