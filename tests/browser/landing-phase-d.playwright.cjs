// Phase D: landing hero Before/After and Section 5 (3D villa plots + floorplate), at 1280px and 390px.
/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright')
const BASE = process.env.BASE || 'http://localhost:3111'
let fails = 0
const ok = (n, c, d = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}  ${c ? '' : d}`) }
;(async () => {
  const browser = await chromium.launch()
  for (const [label, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport: vp }); const page = await ctx.newPage()
    const errors = []; const chunks = []
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) }); page.on('pageerror', (e) => errors.push(String(e)))
    page.on('request', (r) => { if (/\/_next\/static\/chunks\/.*\.js/.test(r.url())) chunks.push(r.url()) })
    await page.route('**/_vercel/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' })) // Vercel's own beacon does not exist on a local server
    await page.goto(`${BASE}/`, { waitUntil: 'load' })
    const grp = page.getByRole('group', { name: 'Before and after' })
    await grp.waitFor()
    ok(`[${label}] hero shows the Before (flat PDF) first`, (await page.getByText('layout-final-v7.pdf').count()) === 1 && (await page.locator('svg[aria-label^="Villa plot masterplan"]').count()) === 0)
    const bb = await grp.getByRole('button').first().boundingBox()
    if (label === 'phone') ok(`[${label}] switch buttons are 44px+`, bb.height >= 43.5, String(bb.height))
    await grp.getByRole('button', { name: /After/ }).click()
    await page.locator('svg[aria-label^="Villa plot masterplan"]').first().waitFor({ timeout: 15000 })
    const total = () => page.locator('[data-total]').first().innerText()
    const t1 = await total()
    await page.locator('svg[aria-label^="Villa plot masterplan"]').first().getByRole('button', { name: /^Plot P-17/ }).click()
    const t2 = await total()
    ok(`[${label}] After: tapping a plot changes the live ₹ total`, /₹/.test(t1) && /₹/.test(t2) && t1 !== t2, `${t1} -> ${t2}`)
    await grp.getByRole('button', { name: /Before/ }).click()
    ok(`[${label}] switching back shows the PDF`, (await page.getByText('layout-final-v7.pdf').count()) === 1)
    // Section 5
    await page.locator('#tour').scrollIntoViewIfNeeded()
    await page.getByRole('tab', { name: /Inventory and cost sheets/ }).first().click()
    await page.locator('svg[aria-label^="Floor"]').waitFor({ timeout: 15000 })
    ok(`[${label}] Section 5 floor plate loads on demand`, true)
    await page.getByRole('group', { name: 'Floor' }).getByRole('button', { name: 'Floor 6' }).click()
    ok(`[${label}] floor selector changes the floor`, (await page.locator('svg[aria-label^="Floor 6"]').count()) === 1)
    const f1 = await total()
    const flats = page.locator('svg[aria-label^="Floor 6"]').getByRole('button')
    await flats.nth((await flats.evaluateAll((els) => els.findIndex((e) => e.getAttribute('aria-pressed') === 'true')) + 1) % 4).click()
    ok(`[${label}] a flat updates the ₹ total`, (await total()) !== f1)
    await page.getByRole('group', { name: 'Project type' }).getByRole('button', { name: 'Villa plots' }).click()
    await page.locator('svg[aria-label*="in 3D"]').waitFor()
    ok(`[${label}] villa plots open in 3D by default`, (await page.locator('svg[aria-label*="in 3D"] [role=button]').count()) === 12)
    const a = await total()
    await page.locator('svg[aria-label*="in 3D"]').getByRole('button', { name: /^Plot P-31/ }).click()
    ok(`[${label}] 3D plot drives the cost sheet (corner plot)`, (await total()) !== a && /P-31/.test(await page.locator('[aria-live=polite]').last().innerText()))
    await page.locator('svg[aria-label*="in 3D"]').getByRole('button', { name: /^Plot P-24/ }).focus(); await page.keyboard.press('Enter')
    ok(`[${label}] 3D plots work from the keyboard`, /P-24/.test(await page.locator('[aria-live=polite]').last().innerText()))
    await page.getByRole('group', { name: 'Masterplan view' }).getByRole('button', { name: '2D plan' }).click()
    ok(`[${label}] 2D plan is still available`, (await page.locator('svg[aria-label*="in 3D"]').count()) === 0 && (await page.locator('svg[aria-label^="Villa plot masterplan"]').count()) === 1)
    const ow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    ok(`[${label}] no horizontal overflow`, ow <= 0, String(ow))
    ok(`[${label}] no console errors`, errors.length === 0, errors.join(' | ').slice(0, 200))
    await ctx.close()
    // first load: heavy visuals are not in the initial HTML
    const c2 = await browser.newContext({ viewport: vp }); const p2 = await c2.newPage()
    const html = await (await p2.request.get(`${BASE}/`)).text()
    ok(`[${label}] server HTML has the Before but no interactive masterplan or inventory explorer`, html.includes('layout-final-v7.pdf') && !html.includes('Villa plot masterplan in 3D') && !/Cost sheet · Plot/.test(html))
    await c2.close()
  }
  await browser.close()
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0)
})()
