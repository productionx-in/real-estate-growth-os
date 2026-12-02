// tests/console-profile.test.mjs — staff edit their own photo and name in the console; Rio visibility setting;
// the console account menu stays inside the screen on phones.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
let passed = 0
const test = (n, fn) => { fn(); passed++; console.log(`  ✓ ${n}`) }

test('console profile page: own photo and name through account-level endpoints', () => {
  const p = read('app/platform/profile/page.tsx')
  assert.match(p, /<ProfilePhoto /); assert.match(p, /<ProfileForm /)
  assert.match(p, /\.eq\('auth_user_id', access\.userId\)/)
  assert.match(read('components/platform/ConsoleShell.tsx'), /href="\/platform\/profile"/)
})
test('console account menu: non-modal (no scroll lock) and kept inside the viewport', () => {
  const s = read('components/platform/ConsoleShell.tsx')
  assert.match(s, /<DropdownMenu modal=\{false\}>/)
  assert.match(s, /collisionPadding=\{8\} className="w-60 max-w-\[calc\(100vw-16px\)\]"/)
})
test('Rio visibility: choices, saved per browser, applied by the bubble, offered in profile settings', () => {
  const r = read('lib/support/rio-prefs.ts')
  assert.match(r, /value: 0, label: 'Hidden'/)
  assert.match(r, /try \{ window\.localStorage\.setItem/)
  const b = read('components/support/SupportBubble.tsx')
  assert.match(b, /RIO_OPACITY_EVENT/); assert.match(b, /hover:!opacity-100/)
  assert.match(read('app/(dashboard)/[orgSlug]/settings/profile/page.tsx'), /<RioOpacityPicker \/>/)
})
console.log(`console-profile: ${passed} passed`)
