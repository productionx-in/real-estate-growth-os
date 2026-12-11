// Rio the character: the expression controller, the Moments rules, the wiring (workspace only, shared controller, no
// competing assistant) and the token rules for the artwork. The artwork is SVG + CSS, so the CSS is checked for every
// expression and for the reduced-motion and hidden-tab guards.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const X = jiti(path.join(root, 'lib/rio/expression.ts'))
const M = jiti(path.join(root, 'lib/rio/moments.ts'))
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const T0 = Date.UTC(2026, 11, 10, 4, 0, 0) // 09:30 India

test('every required expression exists', () => {
  for (const e of ['idle', 'blink', 'thinking', 'listening', 'happy', 'wave', 'present', 'celebrate', 'concerned', 'sleeping', 'avatar']) assert.ok(X.RIO_EXPRESSIONS.includes(e), e)
})

test('modes are held, flashes expire and return to the mode', () => {
  let s = X.request(X.INITIAL_STATE, 'listening', T0)
  assert.equal(X.currentExpression(s, T0), 'listening')
  s = X.request(s, 'happy', T0, 1000)
  assert.equal(X.currentExpression(s, T0 + 500), 'happy')
  assert.equal(X.currentExpression(s, T0 + 1500), 'listening')
  assert.equal(X.expire(s, T0 + 1500).flash, null)
})

test('a stronger flash is not cut short by a weaker one; a stronger one replaces a weaker one', () => {
  let s = X.request(X.INITIAL_STATE, 'concerned', T0, 2000)
  s = X.request(s, 'happy', T0 + 100)
  assert.equal(X.currentExpression(s, T0 + 200), 'concerned')
  s = X.request(X.request(X.INITIAL_STATE, 'happy', T0, 2000), 'celebrate', T0 + 100)
  assert.equal(X.currentExpression(s, T0 + 200), 'celebrate')
})

test('hold times are bounded and avatar/blink are not states', () => {
  assert.equal(X.request(X.INITIAL_STATE, 'wave', T0, 10 ** 9).flash.until, T0 + X.MAX_FLASH_MS)
  assert.equal(X.request(X.INITIAL_STATE, 'wave', T0, 1).flash.until, T0 + 300)
  assert.equal(X.request(X.INITIAL_STATE, 'avatar', T0), X.INITIAL_STATE)
  assert.equal(X.request(X.INITIAL_STATE, 'blink', T0), X.INITIAL_STATE)
})

test('only a resting Rio falls asleep, and any activity wakes it', () => {
  assert.equal(X.onInactive(X.INITIAL_STATE).mode, 'sleeping')
  assert.equal(X.onInactive({ mode: 'thinking', flash: null }).mode, 'thinking')
  assert.equal(X.onInactive({ mode: 'listening', flash: null }).mode, 'listening')
  assert.equal(X.onActivity({ mode: 'sleeping', flash: null }).mode, 'idle')
})

test('blinking is natural: 2.8–6.2 s apart, brief, only while awake and facing forward', () => {
  assert.equal(X.nextBlinkDelay(0), 2800); assert.equal(X.nextBlinkDelay(1), 6200); assert.equal(X.nextBlinkDelay(-5), 2800)
  assert.ok(X.BLINK_MS >= 100 && X.BLINK_MS <= 200)
  for (const e of ['idle', 'listening', 'thinking', 'wave', 'present']) assert.equal(X.canBlink(e), true, e)
  for (const e of ['sleeping', 'happy', 'celebrate', 'concerned', 'avatar']) assert.equal(X.canBlink(e), false, e)
})

const base = { now: new Date(T0), firstName: 'Asha', role: 'sales_exec', joinedAt: new Date(T0 - 2 * 86_400_000).toISOString(), delivered: [], settings: M.DEFAULT_MOMENT_SETTINGS, muted: false }

test('a recent member gets the first-login introduction, once; an older one meets the new Rio', () => {
  const a = M.pickMoment(base)
  assert.equal(a.key, 'first_login'); assert.equal(a.modal, true); assert.equal(a.periodKey, 'once'); assert.equal(a.expression, 'wave')
  assert.match(a.title, /Asha/)
  const b = M.pickMoment({ ...base, joinedAt: new Date(T0 - 90 * 86_400_000).toISOString() })
  assert.equal(b.key, 'meet_rio'); assert.equal(b.expression, 'present')
  assert.equal(M.pickMoment({ ...base, delivered: [{ key: 'first_login', period: 'once', day: '2026-01-01' }] }).key, 'daily_greeting')
})

test('the daily greeting is a card, once per India day, never on an introduction’s day, and varies', () => {
  const intro = { key: 'meet_rio', period: 'once', day: '2026-01-01' }
  const d = M.pickMoment({ ...base, delivered: [intro] })
  assert.equal(d.key, 'daily_greeting'); assert.equal(d.modal, false); assert.equal(d.periodKey, M.istDate(base.now))
  assert.equal(M.pickMoment({ ...base, delivered: [intro, { key: 'daily_greeting', period: d.periodKey, day: d.periodKey }] }), null)
  assert.equal(M.pickMoment({ ...base, delivered: [{ key: 'first_login', period: 'once', day: M.istDate(base.now) }] }), null)
  const lines = new Set([0, 1, 2, 3, 4, 5].map((n) => M.dailyLine(new Date(T0 + n * 86_400_000), 'Asha')))
  assert.ok(lines.size >= 3, 'greetings rotate')
})

test('India time decides the day and the part of the day', () => {
  assert.equal(M.istDate(new Date(Date.UTC(2026, 11, 10, 19, 0))), '2026-12-11') // 00:30 IST next day
  assert.match(M.dailyLine(new Date(Date.UTC(2026, 11, 10, 4, 0)), 'Asha'), /morning|Morning|Hi Asha/i)
  assert.match(M.dailyLine(new Date(Date.UTC(2026, 11, 10, 14, 0)), 'Asha'), /evening|Evening|Hi Asha/i)
})

test('muted people and switched-off workspaces see nothing; the daily switch keeps introductions', () => {
  assert.equal(M.pickMoment({ ...base, muted: true }), null)
  assert.equal(M.pickMoment({ ...base, settings: { moments: false, daily: true } }), null)
  assert.equal(M.pickMoment({ ...base, settings: { moments: true, daily: false } }).key, 'first_login')
  assert.equal(M.pickMoment({ ...base, settings: { moments: true, daily: false }, delivered: [{ key: 'first_login', period: 'once', day: '2026-01-01' }] }), null)
  assert.deepEqual(M.momentSettingsFrom(undefined), { moments: true, daily: true, celebrations: true, nudges: true })
  assert.deepEqual(M.momentSettingsFrom({ moments: false }), { moments: false, daily: true, celebrations: true, nudges: true })
})

test('moment copy carries no business data and no emoji', () => {
  for (const m of [M.pickMoment(base), M.pickMoment({ ...base, joinedAt: null }), M.pickMoment({ ...base, delivered: [{ key: 'meet_rio', period: 'once', day: '2026-01-01' }] })]) {
    const text = `${m.title} ${m.body}`
    assert.doesNotMatch(text, /\p{Extended_Pictographic}/u)
    assert.doesNotMatch(text, /₹|\d{3,}/)
  }
  assert.equal(M.firstNameOf('  Asha   Rao '), 'Asha'); assert.equal(M.firstNameOf(''), 'there')
})

test('the server decides the period and who: routes use the verified session and a strict body', () => {
  for (const f of ['app/api/rio/moments/route.ts', 'app/api/rio/moments/[key]/route.ts', 'app/api/rio/preferences/route.ts']) {
    const s = read(f)
    assert.match(s, /authorizeOrgAccess\(/, f)
    assert.doesNotMatch(s, /(profileId|profile_id|role|periodKey|period_key)\s*:\s*z\./, `${f}: the body never names the person, role or period`)
  }
  assert.match(read('app/api/rio/moments/[key]/route.ts'), /\.strict\(\)/)
  assert.match(read('app/api/rio/moments/[key]/route.ts'), /checkDistributedRateLimit/)
  assert.match(read('app/api/rio/preferences/route.ts'), /\['owner', 'admin'\]/)
  assert.match(read('lib/rio/moments-server.ts'), /period_key: eligible\.periodKey/) // the period is the server's own, never the request's
})

test('the migration is server-only, tenant-guarded and idempotent', () => {
  const s = read('supabase/migrations/20260147_rio_moments.sql')
  assert.match(s, /ENABLE ROW LEVEL SECURITY/); assert.match(s, /REVOKE ALL ON public\.rio_moment_deliveries FROM PUBLIC, anon, authenticated/)
  assert.match(s, /UNIQUE \(org_id, profile_id, moment_key, period_key\)/); assert.match(s, /not a member of this workspace/)
  assert.match(s, /ADD COLUMN IF NOT EXISTS rio JSONB/); assert.doesNotMatch(s, /DROP (TABLE|COLUMN)/i)
})

test('Moments live only in the workspace; the assistant is the existing SupportBubble sharing one controller', () => {
  const hosts = []
  const walk = (d) => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) { if (!['node_modules', '.next', '.git'].includes(e.name)) walk(p) } else if (/\.tsx$/.test(e.name) && /<RioMomentsHost/.test(read(p))) hosts.push(p) } }
  walk('app'); walk('components')
  // The workspace layout, and the development-only showcase (which 404s in production).
  assert.deepEqual(hosts.sort(), ['app/(dashboard)/[orgSlug]/layout.tsx', 'app/dev/rio/Showcase.tsx'])
  assert.match(read('app/dev/rio/page.tsx'), /isProduction[\s\S]*notFound\(\)/)
  const bubble = read('components/support/SupportBubble.tsx')
  assert.match(bubble, /RioScope/); assert.match(bubble, /RioExpression/); assert.match(bubble, /RIO_OPEN_EVENT/); assert.match(bubble, /\/api\/assistant/)
  assert.match(read('components/rio/RioSupportBubble.tsx'), /Ask Rio, the RE by PX assistant/)
})

test('situations are connected: toasts, achievements, assistant states, workspace welcome', () => {
  assert.match(read('components/ui/toast.tsx'), /rioExpress\('happy'\)[\s\S]*rioExpress\('concerned'\)/)
  assert.match(read('components/notifications/LiveAlerts.tsx'), /rioExpress\('celebrate'\)/)
  assert.match(read('components/support/SupportBubble.tsx'), /'thinking'[\s\S]*'listening'/)
  assert.match(read('components/rio/RioProvider.tsx'), /welcome/)
  assert.match(read('app/(dashboard)/[orgSlug]/layout.tsx'), /<RioProvider welcome>/)
})

test('the artwork: every expression has CSS, colours are tokens, motion is guarded', () => {
  const css = read('app/globals.css')
  for (const e of ['thinking', 'listening', 'happy', 'wave', 'present', 'celebrate', 'concerned', 'sleeping']) assert.match(css, new RegExp(`\\.rio\\[data-rio="${e}"\\]`), e)
  assert.match(css, /\.rio\[data-paused="true"\]/); assert.match(css, /\.rio\[data-static="true"\]/)
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]{0,200}animation-duration: 0\.01ms !important/)
  const svg = read('components/rio/RioAvatar.tsx')
  assert.doesNotMatch(svg.replace(/#fff/g, ''), /#[0-9a-fA-F]{3,8}\b/, 'no raw hex colours in the artwork other than white highlights')
  assert.doesNotMatch(svg, /from 'framer-motion'|from 'three'|lottie|gsap/)
  for (const t of ['--rio-body', '--rio-cyan', '--rio-beak', '--rio-badge']) assert.match(css, new RegExp(`${t}:`))
})

test('optional image overrides fall back to the SVG; none are required', () => {
  assert.deepEqual(Object.keys(jiti(path.join(root, 'lib/rio/assets.ts')).RIO_IMAGE_OVERRIDES), [])
  assert.match(read('components/rio/RioExpression.tsx'), /onError/)
})

test('small placements use the approved head render, with the SVG as fallback', async () => {
  const { RIO_HEAD_IMAGE } = jiti(path.join(root, 'lib/rio/assets.ts'))
  assert.equal(RIO_HEAD_IMAGE, '/rio/head.webp')
  assert.ok(fs.existsSync(path.join(root, 'public/rio/head.webp')), 'the head render ships with the app')
  assert.ok(fs.statSync(path.join(root, 'public/rio/head.webp')).size < 120_000, 'kept small')
  assert.match(read('components/rio/RioExpression.tsx'), /variant === 'head'/)
  assert.match(read('components/rio/RioSupportBubble.tsx'), /variant="head"/)
  assert.match(read('components/support/SupportBubble.tsx'), /variant="head"/)
})
