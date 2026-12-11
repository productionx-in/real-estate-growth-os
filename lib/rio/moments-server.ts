// lib/rio/moments-server.ts — the server side of Rio Moments. Every function takes a service-role client and the
// caller's verified org and profile (from authorizeOrgAccess); nothing here trusts the browser for who the person is, which
// workspace, or which period a moment belongs to. Tables are not in the generated types, so the client is untyped.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { MemberRole } from '@/types/database'
import { firstNameOf, istDate, isMomentKey, momentSettingsFrom, MUTE_KEY, MUTE_NUDGES_KEY, ONCE, DEFAULT_MOMENT_SETTINGS, type Moment, type RioMomentSettings } from '@/lib/rio/moments'
import { dueMoments, seesPipeline } from '@/lib/rio/milestones'
import { readPersonFacts } from '@/lib/rio/milestones-server'

type Db = SupabaseClient

/** The workspace's Rio switches. Until migration 20260147 is applied (or on any read error) they are on. */
export async function readRioSettings(db: Db, orgId: string): Promise<RioMomentSettings> {
  const { data, error } = await db.from('org_settings').select('rio').eq('org_id', orgId).maybeSingle()
  if (error) return DEFAULT_MOMENT_SETTINGS
  return momentSettingsFrom((data as { rio?: unknown } | null)?.rio)
}

export async function saveRioSettings(db: Db, orgId: string, actorProfileId: string, patch: Partial<RioMomentSettings>): Promise<RioMomentSettings | null> {
  const next = { ...(await readRioSettings(db, orgId)), ...patch }
  const { error } = await db.from('org_settings').upsert({ org_id: orgId, rio: next, updated_by: actorProfileId, updated_at: new Date().toISOString() }, { onConflict: 'org_id' })
  return error ? null : next
}

interface Row { moment_key: string; period_key: string; shown_at: string }

async function deliveries(db: Db, orgId: string, profileId: string): Promise<Row[] | null> {
  const { data, error } = await db.from('rio_moment_deliveries').select('moment_key, period_key, shown_at')
    .eq('org_id', orgId).eq('profile_id', profileId).order('shown_at', { ascending: false }).limit(60)
  if (error) return null // the table is not there yet (before 20260147) or the read failed: the caller shows nothing
  return (data ?? []) as Row[]
}

export async function isMuted(db: Db, orgId: string, profileId: string, key: typeof MUTE_KEY | typeof MUTE_NUDGES_KEY = MUTE_KEY): Promise<boolean> {
  const rows = await deliveries(db, orgId, profileId)
  return !!rows?.some((r) => r.moment_key === key)
}

/** The person's own switches: every moment ('*'), or only progress and reminders ('*n'). */
export async function setMuted(db: Db, orgId: string, profileId: string, muted: boolean, key: typeof MUTE_KEY | typeof MUTE_NUDGES_KEY = MUTE_KEY): Promise<boolean> {
  if (muted) {
    const { error } = await db.from('rio_moment_deliveries').upsert({ org_id: orgId, profile_id: profileId, moment_key: key, period_key: ONCE }, { onConflict: 'org_id,profile_id,moment_key,period_key', ignoreDuplicates: true })
    return !error
  }
  const { error } = await db.from('rio_moment_deliveries').delete().eq('org_id', orgId).eq('profile_id', profileId).eq('moment_key', key)
  return !error
}

/** Every moment due for this person now, in queue order (P1 achievements, P2 introductions, P3 daily, P4 nudges). Nothing is recorded here. */
export async function momentsFor(db: Db, a: { orgId: string; profileId: string; fullName: string; role: MemberRole; now?: Date }): Promise<Moment[]> {
  const now = a.now ?? new Date()
  const [settings, rows, member] = await Promise.all([
    readRioSettings(db, a.orgId),
    deliveries(db, a.orgId, a.profileId),
    db.from('org_members').select('joined_at').eq('org_id', a.orgId).eq('profile_id', a.profileId).maybeSingle(),
  ])
  if (rows === null) return [] // the table is not there yet: show nothing rather than guess
  const muted = rows.some((r) => r.moment_key === MUTE_KEY)
  const nudgesMuted = rows.some((r) => r.moment_key === MUTE_NUDGES_KEY)
  const real = rows.filter((r) => r.moment_key !== MUTE_KEY && r.moment_key !== MUTE_NUDGES_KEY)
  const delivered = real.map((r) => ({ key: r.moment_key, period: r.period_key, day: istDate(new Date(r.shown_at)) }))
  // Business rows are read only when a switch could let them show, and only for roles that see pipeline numbers.
  const want = { achievements: !muted && settings.moments && settings.celebrations, nudges: !muted && !nudgesMuted && settings.moments && settings.nudges }
  const facts = await readPersonFacts(db, { orgId: a.orgId, profileId: a.profileId, role: a.role, now, want })
  const lastNudgeAt = real.find((r) => /^(prog_|due_|visit_)/.test(r.moment_key))?.shown_at ?? null
  return dueMoments({
    now, firstName: firstNameOf(a.fullName), role: a.role, joinedAt: (member.data as { joined_at?: string } | null)?.joined_at ?? null,
    delivered, settings, muted, pipeline: seesPipeline(a.role), gamificationOn: facts.gamificationOn, unlocks: facts.unlocks, targets: facts.targets,
    due: facts.due, nudgesMuted, lastNudgeAt,
  })
}

/** The one moment to show now, or null. */
export async function momentFor(db: Db, a: { orgId: string; profileId: string; fullName: string; role: MemberRole; now?: Date }): Promise<Moment | null> {
  return (await momentsFor(db, a))[0] ?? null
}


/**
 * Records that a moment was shown. Returns `fresh: true` only for the call that created the row, so a second tab or a
 * retry learns it must not show the moment again. The caller must re-check eligibility: a moment that is switched off or
 * muted is refused here as well.
 */
export async function recordShown(db: Db, a: { orgId: string; profileId: string; fullName: string; role: MemberRole; key: string; now?: Date }): Promise<{ ok: boolean; fresh: boolean }> {
  if (!isMomentKey(a.key)) return { ok: false, fresh: false }
  const now = a.now ?? new Date()
  // Eligible means due right now by the same rules as the check; the browser may have deferred it while someone was typing, so
  // it need not still be first in the queue, but it must still be due (not delivered, not switched off, not muted).
  const eligible = (await momentsFor(db, { ...a, now })).find((m) => m.key === a.key)
  if (!eligible) return { ok: true, fresh: false }
  const { data, error } = await db.from('rio_moment_deliveries')
    .upsert({ org_id: a.orgId, profile_id: a.profileId, moment_key: a.key, period_key: eligible.periodKey, shown_at: now.toISOString() }, { onConflict: 'org_id,profile_id,moment_key,period_key', ignoreDuplicates: true })
    .select('id')
  if (error) return { ok: false, fresh: false }
  return { ok: true, fresh: (data?.length ?? 0) > 0 }
}

/** Marks the person's own recent delivery of this moment dismissed or acted on (the period is not needed: the row is the caller's, for this key, shown in the last few days). */
export async function recordOutcome(db: Db, a: { orgId: string; profileId: string; key: string; action: 'dismissed' | 'acted'; now?: Date }): Promise<boolean> {
  if (!isMomentKey(a.key)) return false
  const now = a.now ?? new Date()
  const col = a.action === 'dismissed' ? 'dismissed_at' : 'acted_at'
  const { error } = await db.from('rio_moment_deliveries').update({ [col]: now.toISOString() })
    .eq('org_id', a.orgId).eq('profile_id', a.profileId).eq('moment_key', a.key).gte('shown_at', new Date(now.getTime() - 4 * 86_400_000).toISOString()).is(col, null)
  return !error
}
