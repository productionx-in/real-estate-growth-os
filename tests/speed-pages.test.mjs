// tests/speed-pages.test.mjs — PR 3 (speed): region, skeletons for every primary route, static marketing pages, no
// speculative prefetch of heavy/auth pages, long-cache brand assets, and the "Open workspace" label reading only the
// cookie's name.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
let n = 0
const ok = (cond, msg) => { assert.ok(cond, msg); n++; console.log('  ✓ ' + msg) }

console.log('SPEED')
ok(JSON.parse(read('vercel.json')).regions.join() === 'bom1', 'functions run in Mumbai (bom1), next to the database')

const W = 'app/(dashboard)/[orgSlug]'
for (const r of ['today', 'leads', 'leads/[leadId]', 'visits', 'calendar', 'sales', 'projects', 'projects/[projectId]', 'inventory', 'analytics', 'team', 'integrations', 'settings']) {
  ok(fs.existsSync(path.join(root, W, r, 'loading.tsx')), `workspace /${r} has its own skeleton`)
}
const platformRoutes = fs.readdirSync(path.join(root, 'app/platform'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
ok(fs.existsSync(path.join(root, 'app/platform/loading.tsx')), 'console has a fallback skeleton for every /platform/* page')
for (const r of ['organisations', 'support', 'sales', 'projects', 'plot-maps', 'imports', 'people', 'staff', 'audit', 'payments', 'pricing', 'website-content']) {
  ok(platformRoutes.includes(r) && fs.existsSync(path.join(root, 'app/platform', r, 'loading.tsx')), `console /platform/${r} has its own skeleton`)
}

// Marketing pages must not make themselves dynamic (only /demo reads searchParams).
for (const f of ['components/marketing/MarketingHeader.tsx', 'components/marketing/MarketingFooter.tsx', 'components/marketing/MarketingShell.tsx', 'app/page.tsx', 'app/pricing/page.tsx', 'app/features/page.tsx']) {
  const src = read(f)
  ok(!/\bcookies\(\)|\bheaders\(\)|force-dynamic/.test(src), `${f} stays static (no cookies(), headers() or force-dynamic)`)
}

// No speculative prefetch of the sign-in and demo pages, nor of closed menus, nor of the footer.
const footer = read('components/marketing/MarketingFooter.tsx')
ok(/<SiteLink className=\{link\} href=\{l\.href\} prefetch=\{false\}>/.test(footer), 'footer links are not prefetched')
const header = read('components/marketing/MarketingHeader.tsx')
ok(/<Link href=\{p\.path\} prefetch=\{false\}/.test(header), 'links inside the closed Product/Solutions menus are not prefetched')
ok(/prefetch=\{cta\.href === "\/demo" \? false : undefined\}/.test(header), 'the header "Book a demo" button is not prefetched')
ok(/<Link href="\/select-org" prefetch=\{false\}/.test(read('components/marketing/OpenWorkspaceLink.tsx')) && /<Link href="\/login" prefetch=\{false\}/.test(read('components/marketing/OpenWorkspaceLink.tsx')), '/login and /select-org links are not prefetched')
let bare = []
const walk = (d) => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
  const p = path.join(d, e.name)
  if (e.isDirectory()) { if (!['node_modules', '.next'].includes(e.name)) walk(p) } else if (/\.tsx$/.test(e.name)) {
    for (const m of read(p).matchAll(/<Link href="\/(demo|login)"[^>]*>/g)) if (!/prefetch=\{false\}/.test(m[0])) bare.push(p + ' ' + m[0].slice(0, 40))
  } } }
walk('app'); walk('components')
ok(bare.length === 0, `every literal <Link href="/demo|/login"> is prefetch={false} ${bare.join('; ')}`)

// Brand assets: a year, immutable.
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const cfg = (await jiti.import(path.join(root, 'next.config.ts'))).default
const rules = await cfg.headers()
const brand = rules.find((r) => r.source === '/brand/:path*')
ok(brand && brand.headers.some((h) => h.key === 'Cache-Control' && /max-age=31536000/.test(h.value) && /immutable/.test(h.value)), '/brand/* is served with a one-year immutable Cache-Control')

// "Open workspace": the session cookie is browser-readable by design, and only its name is looked at.
const dist = fs.readFileSync(path.join(root, 'node_modules/@supabase/ssr/dist/main/utils/constants.js'), 'utf8')
ok(/httpOnly:\s*false/.test(dist), '@supabase/ssr sets the session cookie with httpOnly: false')
ok(!/httpOnly/.test(read('lib/supabase/server.ts') + read('proxy.ts')), 'this app does not override the cookie to HttpOnly')
const link = read('components/marketing/OpenWorkspaceLink.tsx')
ok(/useSyncExternalStore/.test(link) && /\^sb-\.\+-auth-token/.test(link) && !/split\('='\)/.test(link), 'the label reads only the cookie name, and server and first client render agree')

console.log(`\nALL ${n} SPEED TESTS PASSED`)
