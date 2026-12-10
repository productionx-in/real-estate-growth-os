// tests/marketing-motion.test.mjs — PR 5: the home page shows its story as motion visuals (GPU-only, reduced-motion safe,
// no client JS except the inventory toggle), with sample data labelled, no unbuilt features, and the SEO / AEO / GEO / AIO
// layer underneath: JSON-LD (Service, HowTo, FAQPage from visible text), llms-full.txt, and crawlable allow-lists.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
let passed = 0
function test(name, fn) { fn(); passed++; console.log(`  ✓ ${name}`) }
console.log('MARKETING MOTION + SEO LAYER (PR 5)')
const dir = 'components/marketing/motion'
const files = fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.tsx'))
const css = read('app/globals.css')

test('every motion visual has an accessible name and says its data is a sample', () => {
  assert.ok(files.length >= 5, 'five visuals')
  for (const f of files) {
    const src = read(`${dir}/${f}`)
    assert.match(src, /aria-label=|<figcaption|aria-label\b/, `${f} is labelled`)
    assert.match(src, /[Ss]ample|[Ii]llustration/, `${f} labels itself as sample / illustration`)
  }
})

test('only the inventory toggle is a client component; the rest ship no JavaScript', () => {
  for (const f of files) assert.equal(/^'use client'/.test(read(`${dir}/${f}`)), f === 'InventoryCostBento.tsx', f)
})

test('motion uses transform / opacity / stroke-dashoffset only and stops for reduced motion', () => {
  const block = css.slice(css.indexOf('Marketing motion (PR 5)'))
  for (const frames of block.match(/@keyframes mk-[\s\S]*?\n(?=@keyframes|\.mk-flow-line)/g) ?? []) assert.doesNotMatch(frames, /\b(width|height|top|left|margin)\s*:/, 'no layout properties animated')
  assert.match(block, /prefers-reduced-motion: reduce[\s\S]*animation: none !important/)
  for (const k of ['mk-flow-line', 'mk-float', 'mk-pop', 'mk-slide', 'mk-pulse', 'mk-mark', 'mk-fill', 'mk-travel']) assert.match(block, new RegExp(`\\.${k}[^}]*animation: none`), `${k} is stopped`)
})

test('no unbuilt features: no store badges, no native apps, no invented metrics or logos', () => {
  const all = files.map((f) => read(`${dir}/${f}`)).join('\n') + read('app/page.tsx')
  assert.doesNotMatch(all, /App Store|Google Play|Download on the|Get it on/i)
  assert.doesNotMatch(all, /\b\d{2,}\s?(\+|k)?\s*(customers|brokers|builders|developers)\b/i)
  assert.doesNotMatch(all, /autopilot|170\+|Vastu/i)
})

test('sources that need the customer’s account are drawn dashed; the website form is the ready one', () => {
  const src = read(`${dir}/SourcesFlow.tsx`)
  assert.match(src, /label: 'Website form', setup: false/)
  for (const s of ['Meta lead ads', 'Google Ads', '99acres', 'MagicBricks', 'Housing.com', 'WhatsApp']) assert.match(src, new RegExp(`label: '${s}', setup: true`), s)
  assert.match(src, /strokeDasharray=\{s\.setup/)
})

test('the home page uses the visuals and keeps one h1 and the sourcing lists the claims tests rely on', () => {
  const page = read('app/page.tsx')
  for (const c of ['SourcesFlow', 'BeforeAfterCard', 'RioShowcase', 'InventoryCostBento', 'PartnerReceipt']) assert.match(page, new RegExp(`<${c} />`), c)
  assert.equal((page.match(/<h1[\s>]/g) ?? []).length, 1)
  assert.match(page, /aria-label="Connect with your own account"/)
})

test('JSON-LD: Service, HowTo and FAQPage come from visible home content; contact details are the owner-approved ones', () => {
  const ld = read('components/marketing/JsonLd.tsx')
  for (const t of ["'@type': 'Service'", "'@type': 'HowTo'", "'@type': 'FAQPage'", "'@type': 'PostalAddress'", 'telephone: LEGAL.phone']) assert.ok(ld.includes(t), t)
  assert.doesNotMatch(ld.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*\*.*?\*\//g, ''), /aggregateRating|'Review'|offers|priceRange|'price'/i)
  assert.match(read('app/page.tsx'), /howToJsonLd\(howItWorks\.items/)
})

test('llms-full.txt exists, is generated from the capability register and is crawlable', () => {
  const r = read('app/llms-full.txt/route.ts')
  assert.match(r, /CAPABILITIES/); assert.match(r, /not_available/)
  assert.match(read('app/robots.ts'), /'\/llms-full\.txt'/); assert.match(read('proxy.ts'), /'\/llms-full\.txt'/)
})

console.log(`\nMarketing motion: ${passed} checks passed.`)
