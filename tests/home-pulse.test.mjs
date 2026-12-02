// tests/home-pulse.test.mjs — the live strip on Home (lib/dal/home-pulse.ts): a sales executive sees only their own
// numbers; the team strip is for managers only; the week runs Monday to Sunday in India time.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
let passed = 0
const test = (n, fn) => { fn(); passed++; console.log(`  ✓ ${n}`) }
test('scope: own queue narrows every query; team only for managers viewing the whole workspace', () => {
  const d = read('lib/dal/home-pulse.ts')
  assert.match(d, /if \(profileId\) \{ leadsQ = leadsQ\.eq\('assigned_to', profileId\); visitsQ = visitsQ\.eq\('assigned_to', profileId\); tasksQ = tasksQ\.eq\('assigned_to', profileId\) \}/)
  assert.match(d, /includeTeam && !profileId \? teamNow\(orgId\)/)
  assert.match(d, /const monday = today - \(\(istDow \+ 6\) % 7\) \* DAY/)
  assert.match(read('app/(dashboard)/[orgSlug]/page.tsx'), /getHomePulse\(org\.id, mine \? viewProfileId : null, viewIsManager\)/)
})
console.log(`home-pulse: ${passed} passed`)
