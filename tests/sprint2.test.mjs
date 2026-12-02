// tests/sprint2.test.mjs — spatial roadmap sprint 2: hold countdown, 9 PM brief numbers, calling desk, site location.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
let passed = 0
const test = async (n, fn) => { await fn(); passed++; console.log(`  ✓ ${n}`) }

const B = await jiti.import(path.join(root, 'lib/jobs/executive-brief.ts'))
const H = await jiti.import(path.join(root, 'lib/inventory/hold.ts'))

await test('brief: answered-within-5-minutes counts from when the lead arrived; five lines', () => {
  const t0 = '2026-12-02T05:00:00Z'
  const b = B.computeBrief({ leads: [
    { created_at: t0, received_at: null, first_action_at: '2026-12-02T05:04:00Z' },
    { created_at: t0, received_at: '2026-12-02T04:50:00Z', first_action_at: '2026-12-02T05:01:00Z' },
    { created_at: t0, received_at: null, first_action_at: null },
  ], visitsCompleted: 2, held: 1, booked: 1, overdueFollowUps: 0 })
  assert.equal(b.newLeads, 3); assert.equal(b.answeredPct, 33)
  assert.deepEqual(b.lines, ['3 new leads', '33% answered within 5 minutes', '2 site visits completed', '1 unit held · 1 unit booked', 'No overdue follow-ups'])
  assert.equal(B.computeBrief({ leads: [], visitsCompleted: 0, held: 0, booked: 0, overdueFollowUps: 3 }).answeredPct, null)
})

await test('hold countdown text', () => {
  const now = Date.parse('2026-12-02T10:00:00Z')
  assert.equal(H.holdLeft('2026-12-02T13:20:00Z', now).text, '3h 20m left')
  assert.equal(H.holdLeft('2026-12-04T11:00:00Z', now).text, '2d 1h left')
  assert.equal(H.holdLeft('2026-12-02T09:00:00Z', now).text, 'releasing now')
})

await test('hold warning and brief are wired: migration, alert settings, inbox kinds, job, schedule', () => {
  const sql = read('supabase/migrations/20260116_hold_warnings.sql')
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.warn_expiring_holds\(\)/)
  assert.match(sql, /held_until <= now\(\) \+ interval '2 hours'/)
  assert.match(sql, /'regrow-executive-brief', '31 15 \* \* \*'/)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.warn_expiring_holds\(\) FROM PUBLIC, anon, authenticated/)
  const kinds = read('lib/notifications/kinds.ts')
  for (const k of ['hold_expiring', 'daily_brief']) assert.match(kinds, new RegExp(`${k}: \\{`))
  assert.match(read('lib/jobs/handlers.ts'), /'brief\.executive': \(job, db\) => executiveBrief\(job, db\)/)
  assert.match(read('lib/jobs/executive-brief.ts'), /if \(org\.is_demo\) continue/)
})

await test('calling desk: one row per buyer, outcomes go through the outcome API (which schedules the next step)', () => {
  const d = read('components/today/CallingDesk.tsx')
  assert.match(d, /seen\.has\(l\.id\)/)
  assert.match(d, /fetch\(`\/api\/leads\/\$\{sel\.id\}\/outcome`/)
  assert.match(read('app/(dashboard)/[orgSlug]/today/page.tsx'), /<CallingDesk /)
})

await test('site location: only valid coordinates, directions via Google Maps, no referrer', () => {
  assert.match(read('lib/dal/spatial.ts'), /Math\.abs\(lat\) <= 90 && Math\.abs\(lng\) <= 180/)
  const c = read('components/plots/SiteLocation.tsx')
  assert.match(c, /google\.com\/maps\/dir\/\?api=1&destination=/); assert.match(c, /referrerPolicy="no-referrer"/)
})
console.log(`sprint2: ${passed} passed`)
