// tests/proxy-matcher.test.mjs
// The proxy must not run for public marketing pages (they are static), and must still run everywhere it has work to do.
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const { config } = await jiti.import(path.join(root, 'proxy.ts'))
const { MARKETING_PATHS, LEGAL_PATHS } = await jiti.import(path.join(root, 'lib/site/urls.ts'))

const pathRule = config.matcher.find((m) => typeof m === 'string')
const re = new RegExp('^' + pathRule + '$')
const runs = (p) => re.test(p)

let n = 0
const ok = (cond, msg) => { assert.ok(cond, msg); n++; console.log('  ✓ ' + msg) }

console.log('PROXY MATCHER')
for (const p of [...MARKETING_PATHS, ...LEGAL_PATHS, '/login']) ok(!runs(p), `${p} is served without the proxy`)
for (const p of ['/brand/re-mark-indigo.svg', '/_next/static/chunks/a.js', '/favicon.ico', '/logo.png']) ok(!runs(p), `${p} is served without the proxy`)

// Everything that needs a session, a redirect or a header still goes through it.
for (const p of ['/acme/leads', '/acme', '/select-org', '/platform', '/platform/audit', '/account/security', '/staff', '/reset-password',
  '/api/leads', '/api/webhooks/meta', '/auth/callback', '/auth/confirm', '/invite/abc', '/register', '/m/' + 'A'.repeat(43),
  '/d/' + 'A'.repeat(43), '/b/ABC123', '/p/skyline', '/capture.js', '/forms/view', '/robots.txt', '/sitemap.xml', '/llms.txt',
  '/pricing/extra', '/features/x', '/resources/a/b', '/demox', '/loginx', '/capture.jsx']) {
  ok(runs(p), `${p} still goes through the proxy`)
}

// A sign-in link that lands on the home page is finished by the proxy (proxy.ts section 1b), so '/' matches with those params only.
const homeRules = config.matcher.filter((m) => typeof m === 'object' && m.source === '/')
ok(homeRules.length === 2 && homeRules.every((r) => r.has?.length === 1), "'/' runs the proxy only with ?code or ?error_code")
ok(homeRules.some((r) => r.has[0].key === 'code') && homeRules.some((r) => r.has[0].key === 'error_code'), 'both recovery parameters are covered')

console.log(`\nALL ${n} PROXY MATCHER TESTS PASSED`)
