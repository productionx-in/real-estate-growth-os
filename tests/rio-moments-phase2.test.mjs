// Rio Moments phase 2: verified achievement celebrations, once-per-period progress milestones and due reminders, the priority
// queue, and the role boundaries. Pure rules are tested directly; the data readers are checked with a stub client so a role
// that may not see pipeline numbers is proven never to reach a query; the wiring is checked in source.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const M = jiti(path.join(root, 'lib/rio/moments.ts'))
const Q = jiti(path.join(root, 'lib/rio/milestones.ts'))
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const NOW = new Date(Date.UTC(2026, 11, 10, 6, 0, 0)) // 11:30 India, Thursday
const iso = (msAgo) => new Date(NOW.getTime() - msAgo).toISOString()
const HOUR = 3_600_000

const unlock = (o = {}) => ({ key: 'first_close', windowStart: '2000-01-01', title: 'First booking', xp: 75, unlockedAt: iso(HOUR), description: 'Closed your first deal.', metric: 'closed', threshold: 1, window: 'all', ...o })
const target = (o = {}) => ({ id: 't1', metric: 'closed', period: 'week', amount: 8, done: 6, starts: '2026-12-06T18:30:00.000Z', ends: '2026-12-13T18:30:00.000Z', ...o })
const base = {
  now: NOW, firstName: 'Asha', role: 'sales_exec', joinedAt: iso(90 * 86_400_000), delivered: [], settings: M.DEFAULT_MOMENT_SETTINGS, muted: false,
  pipeline: true, gamificationOn: true, unlocks: [], targets: [], due: null, nudgesMuted: false, lastNudgeAt: null,
}
const intro = { key: 'meet_rio', period: 'once', day: '2026-01-01' }
const today = M.istDate(NOW)
const daily = { key: 'daily_greeting', period: today, day: today }
/** Introduced long ago and already greeted today: only celebrations and nudges can be due. */
const quiet = [intro, daily]
const dueNow = { tz: 'Asia/Kolkata', followUps: { count: 3, overdue: 1 }, visits: [] }

test('an unlock becomes a P1 celebration with the milestone’s own title, the person’s name and the verified rule', () => {
  const [m] = Q.dueMoments({ ...base, delivered: quiet, unlocks: [unlock()] })
  assert.equal(m.kind, 'achievement'); assert.equal(m.priority, 1); assert.equal(m.modal, true); assert.equal(m.expression, 'celebrate'); assert.equal(m.confetti, true)
  assert.equal(m.key, 'ach_first_close'); assert.equal(m.periodKey, '2000-01-01'); assert.equal(m.headline, 'First booking')
  assert.match(m.body, /Asha/); assert.match(m.body, /Closed your first deal\./)
  assert.deepEqual(m.facts.map((f) => f.label), ['Milestone', 'Reward', 'Unlocked'])
  assert.equal(m.facts[0].value, '1 deals closed'); assert.equal(m.facts[1].value, '75 points')
  assert.equal(m.primary.action, 'link'); assert.equal(m.primary.to, 'achievements')
})

test('milestone wording comes from the rule: counts, revenue, windows; unknown rules show no invented line', () => {
  assert.equal(Q.milestoneText({ metric: 'closed', threshold: 10, window: 'month' }), '10 deals closed in one month')
  assert.equal(Q.milestoneText({ metric: 'follow_ups', threshold: 50, window: 'all' }), '50 follow-ups completed')
  assert.equal(Q.milestoneText({ metric: 'revenue', threshold: 10_000_000, window: 'all' }), '₹1 Cr booked')
  assert.equal(Q.milestoneText({ metric: 'missions', threshold: 15, window: 'all' }), '15 daily missions completed')
  assert.equal(Q.milestoneText({ metric: 'mystery', threshold: 3 }), null)
  assert.equal(Q.milestoneText({ metric: 'closed' }), null)
  const [m] = Q.dueMoments({ ...base, delivered: quiet, unlocks: [unlock({ metric: undefined, threshold: undefined, xp: 0 })] })
  assert.deepEqual(m.facts.map((f) => f.label), ['Unlocked'])
})

test('a celebration is told once per unlock: delivered ones are skipped, a weekly win in a new week is new, old ones lapse', () => {
  const delivered = [intro, daily, { key: 'ach_first_close', period: '2000-01-01', day: M.istDate(NOW) }]
  assert.equal(Q.dueMoments({ ...base, delivered, unlocks: [unlock()] }).length, 0)
  const weekly = unlock({ key: 'month_closer', windowStart: '2026-12-01', title: 'Closer of the month', window: 'month', threshold: 3 })
  const seen = [intro, daily, { key: 'ach_month_closer', period: '2026-11-01', day: '2026-11-20' }]
  assert.equal(Q.dueMoments({ ...base, delivered: seen, unlocks: [weekly] })[0].key, 'ach_month_closer')
  assert.equal(Q.dueMoments({ ...base, delivered: quiet, unlocks: [unlock({ unlockedAt: iso(4 * 86_400_000) })] }).length, 0, 'older than three days')
  assert.equal(Q.dueMoments({ ...base, delivered: quiet, unlocks: [unlock({ key: 'Bad Key!' })] }).length, 0)
  assert.equal(Q.dueMoments({ ...base, delivered: quiet, unlocks: [unlock({ windowStart: 'soon' })] }).length, 0)
})

test('several unlocks are told oldest first, one per check', () => {
  const list = Q.dueMoments({ ...base, delivered: quiet, unlocks: [unlock({ key: 'b_two', unlockedAt: iso(HOUR) }), unlock({ key: 'a_one', unlockedAt: iso(5 * HOUR) })] })
  assert.deepEqual(list.map((m) => m.key), ['ach_a_one', 'ach_b_two'])
})

test('progress milestones fire at 50, 75 and 90 percent only, never at 100 or below 50', () => {
  const at = (done) => Q.stepReached(done, 100)
  assert.equal(at(49), null); assert.equal(at(50), 50); assert.equal(at(74), 50); assert.equal(at(75), 75); assert.equal(at(89), 75); assert.equal(at(90), 90); assert.equal(at(99), 90); assert.equal(at(100), null); assert.equal(at(140), null)
  assert.equal(Q.stepReached(5, 0), null)
})

test('a jump from 40% to 80% shows the 75% card only; each step is once per target period and returns next period', () => {
  const m = Q.dueMoments({ ...base, delivered: quiet, targets: [target({ done: 6.4, amount: 8 })] })
  assert.equal(m.length, 1); assert.equal(m[0].key, 'prog_closed_week_75'); assert.equal(m[0].kind, 'progress'); assert.equal(m[0].priority, 4); assert.equal(m[0].modal, false)
  const shown = [intro, daily, { key: 'prog_closed_week_75', period: m[0].periodKey, day: M.istDate(NOW) }]
  assert.equal(Q.dueMoments({ ...base, delivered: shown, targets: [target({ done: 6.4 })] }).length, 0, 'never replays in the same period')
  const nextWeek = Q.dueMoments({ ...base, delivered: shown, targets: [target({ done: 4, starts: '2026-12-13T18:30:00.000Z', ends: '2026-12-20T18:30:00.000Z' })] })
  assert.equal(nextWeek[0].key, 'prog_closed_week_50'); assert.notEqual(nextWeek[0].periodKey, m[0].periodKey)
})

test('progress copy is templated from the numbers, mentions what is left, and is deterministic', () => {
  const [m] = Q.dueMoments({ ...base, delivered: quiet, targets: [target({ done: 6, amount: 8 })] })
  assert.equal(m.title, 'Weekly target: 75% reached'); assert.match(m.body, /6 deals of 8 deals\. 2 deals to go\. \d days? left\./)
  assert.deepEqual(Q.dueMoments({ ...base, delivered: quiet, targets: [target()] }), Q.dueMoments({ ...base, delivered: quiet, targets: [target()] }))
  const [r] = Q.dueMoments({ ...base, delivered: quiet, targets: [target({ metric: 'revenue', period: 'month', done: 7_500_000, amount: 10_000_000 })] })
  assert.match(r.body, /₹75\.0 L|₹0\.75 Cr|₹75 L/); assert.equal(r.key, 'prog_revenue_month_75')
})

test('follow-up and site-visit reminders: counts only, once per half-day / per visit, visits only when close', () => {
  const [f] = Q.dueMoments({ ...base, delivered: quiet, due: dueNow })
  assert.equal(f.key, 'due_followups'); assert.equal(f.title, '3 follow-ups are due'); assert.equal(f.body, '1 of them is overdue.'); assert.equal(f.expression, 'concerned'); assert.equal(f.primary.to, 'today')
  assert.match(f.periodKey, /^2026-12-10-a$/)
  assert.equal(Q.dueMoments({ ...base, delivered: [intro, daily, { key: f.key, period: f.periodKey, day: '2026-12-10' }], due: dueNow }).length, 0)
  const later = Q.dueMoments({ ...base, now: new Date(NOW.getTime() + 6 * HOUR), delivered: [intro, daily, { key: f.key, period: f.periodKey, day: '2026-12-10' }], due: dueNow })
  assert.match(later[0].periodKey, /-b$/, 'the afternoon is a new period')
  const id = '3f2b1c7e-1111-4222-8333-444455556666'
  const soon = Q.dueMoments({ ...base, delivered: quiet, due: { tz: 'Asia/Kolkata', followUps: { count: 0, overdue: 0 }, visits: [{ id, at: new Date(NOW.getTime() + 45 * 60_000).toISOString() }, { id: '7f2b1c7e-1111-4222-8333-444455556666', at: new Date(NOW.getTime() + 5 * HOUR).toISOString() }] } })
  assert.equal(soon.length, 1); assert.equal(soon[0].key, 'visit_3f2b1c7e1111'); assert.match(soon[0].title, /^Site visit at 12:15 pm$/i); assert.equal(soon[0].body, 'Starts in 45 minutes.'); assert.equal(soon[0].periodKey, 'once')
  assert.equal(soon[0].primary.to, 'visits')
})

test('the queue is P1 achievement, P2 introduction, P3 daily, P4 nudges, and only the first is shown', () => {
  const all = { ...base, joinedAt: iso(HOUR), unlocks: [unlock()], targets: [target()], due: dueNow }
  assert.deepEqual(Q.dueMoments(all).map((m) => `${m.priority}:${m.kind}`), ['1:achievement', '2:intro', '4:reminder', '4:progress'])
  const afterIntro = Q.dueMoments({ ...all, delivered: [{ key: 'ach_first_close', period: '2000-01-01', day: 'x' }, { key: 'first_login', period: 'once', day: '2000-01-01' }] })
  assert.deepEqual(afterIntro.map((m) => m.kind), ['daily', 'reminder', 'progress'])
  const calm = Q.dueMoments({ ...all, delivered: [{ key: 'ach_first_close', period: '2000-01-01', day: 'x' }, intro, daily] })
  assert.deepEqual(calm.map((m) => m.priority), [4, 4])
  const priorities = Q.dueMoments(all).map((m) => m.priority)
  assert.deepEqual(priorities, [...priorities].sort((a, b) => a - b))
  assert.ok(Q.isNudge({ kind: 'progress' }) && Q.isNudge({ kind: 'reminder' }) && !Q.isNudge({ kind: 'daily' }))
})

test('an overdue reminder outranks a due one, a visit outranks a due follow-up, which outranks progress, and progress ranks by how far along it is', () => {
  const v = { id: '3f2b1c7e-1111-4222-8333-444455556666', at: new Date(NOW.getTime() + 30 * 60_000).toISOString() }
  const order = (due, targets) => Q.dueMoments({ ...base, delivered: quiet, due, targets }).map((m) => m.key)
  assert.deepEqual(order({ tz: 'Asia/Kolkata', followUps: { count: 2, overdue: 1 }, visits: [v] }, [target()]), ['due_followups', 'visit_3f2b1c7e1111', 'prog_closed_week_75'])
  assert.deepEqual(order({ tz: 'Asia/Kolkata', followUps: { count: 2, overdue: 0 }, visits: [v] }, [target()]), ['visit_3f2b1c7e1111', 'due_followups', 'prog_closed_week_75'])
  const two = order(null, [target({ id: 'a', metric: 'closed', done: 4 }), target({ id: 'b', metric: 'contacted', done: 9, amount: 10 })])
  assert.deepEqual(two, ['prog_contacted_week_90', 'prog_closed_week_50'])
})

test('a card is followed by a 20-minute pause before the next nudge, but never delays a celebration', () => {
  const recent = new Date(NOW.getTime() - 5 * 60_000).toISOString()
  assert.equal(Q.dueMoments({ ...base, delivered: quiet, targets: [target()], lastNudgeAt: recent }).length, 0)
  assert.equal(Q.dueMoments({ ...base, delivered: quiet, targets: [target()], lastNudgeAt: new Date(NOW.getTime() - 21 * 60_000).toISOString() }).length, 1)
  assert.equal(Q.dueMoments({ ...base, delivered: quiet, unlocks: [unlock()], targets: [target()], lastNudgeAt: recent })[0].kind, 'achievement')
})

test('switches and mutes: the workspace and the person can each turn celebrations and nudges off', () => {
  const on = { ...base, delivered: quiet, unlocks: [unlock()], targets: [target()], due: dueNow }
  const kinds = (o) => Q.dueMoments({ ...on, ...o }).map((m) => m.kind)
  assert.deepEqual(kinds({}).sort(), ['achievement', 'progress', 'reminder'])
  assert.deepEqual(kinds({ settings: { ...M.DEFAULT_MOMENT_SETTINGS, celebrations: false } }).sort(), ['progress', 'reminder'])
  assert.deepEqual(kinds({ settings: { ...M.DEFAULT_MOMENT_SETTINGS, nudges: false } }), ['achievement'])
  assert.deepEqual(kinds({ nudgesMuted: true }), ['achievement'])
  assert.deepEqual(kinds({ muted: true }), [])
  assert.deepEqual(kinds({ settings: { ...M.DEFAULT_MOMENT_SETTINGS, moments: false } }), [])
  assert.deepEqual(kinds({ gamificationOn: false }).sort(), ['progress', 'reminder'], 'no achievements when performance points are off')
  assert.deepEqual(M.momentSettingsFrom({ celebrations: false, nudges: false }), { moments: true, daily: true, celebrations: false, nudges: false })
})

test('read-only and post-sales never get pipeline numbers; managers and sellers get their own', () => {
  for (const r of ['readonly', 'post_sales']) assert.equal(Q.seesPipeline(r), false, r)
  for (const r of ['owner', 'admin', 'manager', 'team_lead', 'sales_exec']) assert.equal(Q.seesPipeline(r), true, r)
  assert.equal(Q.seesPipeline(null), false); assert.equal(Q.seesPipeline('anything'), false)
  const withFacts = { ...base, delivered: quiet, pipeline: false, unlocks: [unlock()], targets: [target()], due: dueNow }
  assert.deepEqual(Q.dueMoments(withFacts).map((m) => m.kind), [], 'even if facts were passed, a role without pipeline access shows none of them')
  assert.deepEqual(Q.dueMoments({ ...withFacts, delivered: [] }).map((m) => m.kind), ['intro'], 'introductions and greetings are not pipeline data')
})

test('the data readers refuse a role without pipeline access before running any query, and read only the caller’s rows', async () => {
  const S = jiti(path.join(root, 'lib/rio/milestones-server.ts'))
  const boom = { from() { throw new Error('queried') }, rpc() { throw new Error('queried') } }
  for (const role of ['readonly', 'post_sales']) {
    const f = await S.readPersonFacts(boom, { orgId: 'o', profileId: 'p', role, now: NOW, want: { achievements: true, nudges: true } })
    assert.deepEqual(f, S.NO_FACTS, role)
  }
  const src = read('lib/rio/milestones-server.ts')
  assert.match(src, /seesPipeline\(a\.role\)/)
  for (const table of ['achievement_unlocks', 'achievement_defs', 'lead_tasks', 'site_visits', "from('leads')"]) assert.match(src, new RegExp(table.replace(/[()']/g, '.')), table)
  assert.equal((src.match(/\.eq\('org_id'/g) ?? []).length, 5, 'every query is scoped by organisation')
  assert.equal((src.match(/\.eq\('(profile_id|assigned_to)', (a\.)?profileId\)/g) ?? []).length, 3, 'unlocks, tasks and visits are the caller’s own')
  assert.match(src, /canSeeLead\(viewer, l\)/); assert.match(src, /resolveLeadViewer\(/)
  assert.doesNotMatch(src, /getLeaderboard|getMyPerformance|teamProfileIdsOf|listTargets/, 'no one else’s numbers are read')
  assert.match(read('lib/dal/performance.ts'), /export async function getOwnTargetProgress\(orgId: string, profileId: string/)
})

test('the routes take the person from the verified session; the key is validated; only known keys are accepted', () => {
  assert.equal(M.isMomentKey('first_login'), true); assert.equal(M.isMomentKey('ach_first_close'), true)
  assert.equal(M.isMomentKey('prog_closed_week_75'), true); assert.equal(M.isMomentKey('prog_closed_week_60'), false); assert.equal(M.isMomentKey('prog_other_week_75'), false)
  assert.equal(M.isMomentKey('due_followups'), true); assert.equal(M.isMomentKey('visit_3f2b1c7e1111'), true); assert.equal(M.isMomentKey('visit_xyz'), false)
  assert.equal(M.isMomentKey('*'), false); assert.equal(M.isMomentKey('*n'), false); assert.equal(M.isMomentKey("ach_x'; drop"), false); assert.equal(M.isMomentKey(7), false)
  const srv = read('lib/rio/moments-server.ts')
  assert.match(srv, /\.find\(\(m\) => m\.key === a\.key\)/, 'shown requires the moment to be due right now')
  assert.match(srv, /\.gte\('shown_at'/); assert.match(srv, /MUTE_NUDGES_KEY/)
  assert.match(read('app/api/rio/preferences/route.ts'), /\['owner', 'admin'\]/)
  assert.match(read('app/api/rio/preferences/route.ts'), /nudgesMuted/)
})

test('moment copy has no emoji, no lead names or phone numbers, and a "view" action that stays inside the workspace', () => {
  const all = Q.dueMoments({ ...base, joinedAt: iso(HOUR), unlocks: [unlock()], targets: [target()], due: { ...dueNow, visits: [{ id: '3f2b1c7e-1111-4222-8333-444455556666', at: new Date(NOW.getTime() + 30 * 60_000).toISOString() }] } })
  assert.ok(all.length >= 4)
  for (const m of all) {
    const text = `${m.title} ${m.headline ?? ''} ${m.body} ${(m.facts ?? []).map((f) => `${f.label} ${f.value}`).join(' ')}`
    assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, m.key)
    assert.doesNotMatch(text, /\+?\d{10,}|@/, m.key)
    if (m.primary.action === 'link') assert.ok(['performance', 'achievements', 'today', 'visits'].includes(m.primary.to), m.key)
  }
  const host = read('components/rio/RioMomentsHost.tsx')
  assert.match(host, /router\.push\(`\/\$\{orgSlug\}\$\{ROUTES\[to\]\}`\)/)
})

test('the page never interrupts: hidden tabs, typing, open dialogs and another moment all hold a moment back', () => {
  const free = { hidden: false, editing: false, dialogOpen: false, overlayShowing: false }
  assert.equal(Q.shouldDefer(free), false)
  for (const k of Object.keys(free)) assert.equal(Q.shouldDefer({ ...free, [k]: true }), true, k)
  const host = read('components/rio/RioMomentsHost.tsx')
  assert.match(host, /shouldDefer\(/); assert.match(host, /pageBusy\(showing\.current\)/); assert.match(host, /role="dialog"\]\[data-state="open"\]/)
  const shownAt = host.indexOf("action: 'shown'"), busyAt = host.indexOf('pageBusy(showing.current)')
  assert.ok(busyAt > 0 && shownAt > busyAt, 'a moment is recorded as shown only after the page is free')
  assert.match(host, /document\.hidden/); assert.match(host, /fresh/)
})

test('the celebration dialog: Rio celebrates, confetti is decoration only and removed for reduced motion', () => {
  const c = read('components/rio/RioCelebration.tsx')
  assert.match(c, /RioExpression/); assert.match(c, /aria-hidden="true" data-testid="rio-confetti"/); assert.match(c, /Dismiss/); assert.match(c, /moment\.primary\.label/)
  assert.doesNotMatch(c, /bg-(red|blue|green|yellow|purple|indigo|slate|gray)-\d/)
  const css = read('app/globals.css')
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.rio-confetti \{ display: none; \} \}/)
  assert.match(css, /\.rio-confetti > span[\s\S]*animation: rio-confetti-fall[^;]*1 both/, 'it plays once')
  assert.match(read('components/rio/RioMomentsHost.tsx'), /moment\.kind === 'achievement'/)
})

test('the migration is additive and only widens the keys', () => {
  const s = read('supabase/migrations/20260148_rio_moments_phase2.sql')
  assert.doesNotMatch(s, /DROP (TABLE|COLUMN)/i); assert.match(s, /DROP CONSTRAINT IF EXISTS rio_moment_deliveries_moment_key_check/)
  assert.match(s, /\[a-z0-9_\]\{1,80\}\|\\\*n\?/); assert.match(s, /BETWEEN 1 AND 40/)
})
