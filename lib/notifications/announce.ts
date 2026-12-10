// lib/notifications/announce.ts — tell a workspace's people that something happened to their account, at once:
// an in-app notification (bell + banner with a sound while RE is open + phone/desktop push) and an e-mail.
// Used for events the RE team or a teammate causes: a trial extended, a module switched, a support reply or update,
// a teammate joining. Server-only; each event has a dedupe key, so a retry never notifies or e-mails twice.
// Failures are logged and never break the action that caused them.
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/lib/supabase/server'
import { deliverOne } from '@/lib/email/service'
import { emailOf, recipientsFor } from '@/lib/jobs/customer-emails'
import type { CustomerEmailKind } from '@/lib/email/customer'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, 'public', any>

export interface Announcement {
  orgId: string
  /** Who hears about it: the workspace's owners and admins, or one person (a profile id). */
  to: 'admins' | { profileId: string }
  /** Unique per event, e.g. "trial_extended:<subscription>:<new end>". */
  key: string
  /** Omit when the caller records its own in-app notification and only wants the e-mail. */
  notification?: { type: 'account' | 'support' | 'team' | 'daily_brief'; title: string; body: string; path?: (slug: string) => string }
  email?: { kind: CustomerEmailKind; args: (orgName: string, slug: string) => Record<string, unknown> }
}

export async function announce(a: Announcement, db: Db = createServiceClient() as unknown as Db): Promise<void> {
  try {
    const { data: org } = await db.from('organisations').select('name, slug').eq('id', a.orgId).maybeSingle()
    if (!org) return
    let profiles: string[]
    if (a.to === 'admins') {
      const { data } = await db.from('org_members').select('profile_id').eq('org_id', a.orgId).eq('status', 'active').in('role', ['owner', 'admin'])
      profiles = (data ?? []).map((m: { profile_id: string }) => m.profile_id)
    } else profiles = [a.to.profileId]

    const note = a.notification
    const path = note?.path?.(org.slug)
    if (note && profiles.length) {
      const { data: rows } = await db.from('notifications').upsert(profiles.map((p) => ({
        org_id: a.orgId, recipient_profile_id: p, type: note.type,
        title: note.title.slice(0, 200), body: note.body.slice(0, 500),
        data: path ? { path } : {}, dedupe_key: a.key,
      })), { onConflict: 'recipient_profile_id,dedupe_key', ignoreDuplicates: true }).select('id')
      // Phone and desktop push, through the same dispatcher as lead alerts.
      for (const r of (rows ?? []) as { id: string }[]) {
        await db.rpc('enqueue_job', { p_kind: 'notification.dispatch', p_payload: { notification_id: r.id }, p_org_id: a.orgId, p_run_at: new Date().toISOString(), p_dedupe_key: `dispatch:${r.id}` } as never)
      }
    }

    if (a.email) {
      const to = a.to === 'admins' ? await recipientsFor(db, a.orgId) : await emailOf(db, a.to.profileId)
      if (!to.length) return
      const { data: ids, error } = await db.rpc('enqueue_customer_email', {
        p_org: a.orgId, p_kind: a.email.kind, p_event_key: a.key, p_recipients: to, p_template: 'customer',
        p_payload: { kind: a.email.kind, args: a.email.args(org.name, org.slug) },
      } as never)
      if (error) { console.error('[announce] e-mail not queued', a.email.kind, error.message); return }
      for (const id of (ids as string[] | null) ?? []) await deliverOne(db, id) // first attempt now; the outbox retries the rest
    }
  } catch (e) {
    console.error('[announce] failed', a.key, e instanceof Error ? e.message : e)
  }
}

/** The RE support inbox, for new cases and customer replies (lib/legal.ts's support address unless overridden). */
export async function emailSupportTeam(db: Db, i: { orgId: string; key: string; args: Record<string, unknown> }): Promise<void> {
  try {
    const inbox = (process.env.SUPPORT_INBOX_EMAIL || 're@productionx.in').trim()
    const { data: ids, error } = await db.rpc('enqueue_customer_email', {
      p_org: i.orgId, p_kind: 'support_staff', p_event_key: i.key, p_recipients: [inbox], p_template: 'customer',
      p_payload: { kind: 'support_staff', args: i.args },
    } as never)
    if (error) { console.error('[announce] support e-mail not queued', error.message); return }
    for (const id of (ids as string[] | null) ?? []) await deliverOne(db, id)
  } catch (e) {
    console.error('[announce] support e-mail failed', e instanceof Error ? e.message : e)
  }
}
