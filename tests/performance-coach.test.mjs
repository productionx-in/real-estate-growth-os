// Performance Coach: ranked next steps from a person's own numbers (pure), and the page wiring (static).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createJiti } from 'jiti'
const jiti = createJiti(import.meta.url)
const c = jiti('../lib/performance/coach.ts')
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
let n = 0
const test = (name, fn) => { fn(); n++ }

const now = new Date('2026-12-15T06:00:00Z') // halfway through a 30-day month starting 12-01 (approx)
const month = { starts: '2026-12-01T00:00:00Z', ends: '2026-12-31T00:00:00Z' }
const hist = (xps) => xps.map((xp, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, xp }))
const base = { now, pendingContacts: 0, upcomingFollowUps: 0, contactedThisWeek: 0, targets: [], missions: [], history: hist([0, 0, 0]), xpToNextLevel: null, nextLevelName: null }

test('waiting leads come first, with a link to them', () => {
  const p = c.coach({ ...base, pendingContacts: 4, upcomingFollowUps: 2, missions: [{ title: 'Call 5 leads', done: 1, count: 5, xp: 20, complete: false }] })
  assert.equal(p[0].id, 'waiting'); assert.equal(p[0].tone, 'danger'); assert.equal(p[0].href, 'waiting')
  assert.match(p[0].title, /4 waiting leads/)
})
test('a target well behind pace is flagged with what is needed per day', () => {
  const p = c.coach({ ...base, targets: [{ metric: 'closed', period: 'month', amount: 10, done: 1, ...month }] })
  assert.equal(p[0].tone, 'danger'); assert.match(p[0].title, /Behind on deals closed this month/)
  assert.match(p[0].why, /1 of 10 done, 9 to go — about 0\.6 a day for 16 more days/)
})
test('a target on pace is reported as on track, never as behind', () => {
  const p = c.coach({ ...base, targets: [{ metric: 'closed', period: 'month', amount: 10, done: 6, ...month }] })
  assert.equal(p[0].tone, 'success'); assert.match(p[0].title, /On track/)
})
test('a finished target and an unusable window add nothing', () => {
  const p = c.coach({ ...base, targets: [{ metric: 'closed', period: 'month', amount: 3, done: 3, ...month }, { metric: 'meetings', period: 'custom', amount: 5, done: 0, starts: 'x', ends: 'y' }] })
  assert.deepEqual(p.map((x) => x.id), ['clear'])
})
test('speaking to leads with no follow-up booked is called out; booked follow-ups are encouraged', () => {
  assert.equal(c.coach({ ...base, contactedThisWeek: 3 })[0].id, 'no-followups')
  assert.equal(c.coach({ ...base, upcomingFollowUps: 1 })[0].title, '1 follow-up coming up')
})
test('at most three plays, best first; the list is never empty', () => {
  const p = c.coach({ ...base, pendingContacts: 1, upcomingFollowUps: 2, missions: [{ title: 'm', done: 0, count: 1, xp: 5, complete: false }], targets: [{ metric: 'closed', period: 'month', amount: 10, done: 0, ...month }], history: hist([5, 5, 5, 5]) })
  assert.equal(p.length, 3); assert.equal(p[0].id, 'waiting')
  assert.equal(c.coach(base).length, 1)
})
test('streak counts back from today, or from yesterday when today is still empty', () => {
  assert.equal(c.streakDays(hist([0, 4, 3, 5])), 3)
  assert.equal(c.streakDays(hist([0, 4, 3, 0])), 2)
  assert.equal(c.streakDays(hist([4, 0, 0])), 0)
})
test('level nudge only when it is close', () => {
  assert.equal(c.coach({ ...base, xpToNextLevel: 30, nextLevelName: 'Pro' })[0].id, 'level')
  assert.equal(c.coach({ ...base, xpToNextLevel: 300, nextLevelName: 'Pro' })[0].id, 'clear')
})
test('same input, same advice (no randomness, no AI call)', () => {
  const i = { ...base, pendingContacts: 2, targets: [{ metric: 'revenue', period: 'month', amount: 5e6, done: 1e6, ...month }] }
  assert.deepEqual(c.coach(i), c.coach(i))
  assert.doesNotMatch(read('lib/performance/coach.ts'), /fetch\(|anthropic|openai|Math\.random/i)
})
test('My performance shows the coach from the person’s own numbers; links only for the person themselves', () => {
  const page = read('app/(dashboard)/[orgSlug]/performance/page.tsx')
  assert.match(page, /<CoachCard plays=\{plays\} orgSlug=\{orgSlug\} own=\{own\} \/>/)
  assert.match(page, /coach\(\{[\s\S]*pendingContacts: p\.pendingContacts/)
  assert.match(read('components/performance/CoachCard.tsx'), /!own \|\| !h \? null/)
})
console.log(`Performance coach: ${n} checks passed.`)
