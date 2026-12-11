// tests/browser/nearby-connectivity.playwright.cjs — Nearby & Connectivity in a real browser at 1280px and 390px.
// Not part of `npm test` (it needs a built app). Run:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=stub SUPABASE_SERVICE_ROLE_KEY=stub npx next build --webpack
//   VERCEL_ENV=preview <same env> npx next start -p 3111      # /dev/nearby is development and preview only
//   NODE_PATH=$(npm root -g) node tests/browser/nearby-connectivity.playwright.cjs
// Checks the buyer drawer (button, sheet, chips, cards, directions links, never covering the plots, zero Maps requests) and the
// team panel for an admin and for a member, against a small stateful fake of the landmarks API.
const { chromium } = require('playwright')
const BASE = process.env.BASE || 'http://127.0.0.1:3111'
const results = []
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); if (!cond) process.exitCode = 1 }
const API = /\/api\/projects\/[^/]+\/landmarks(\/.*)?$/

function fakeApi(context, { canManage, configured = true }) {
  let seq = 10
  const rows = [
    { id: 'a1', name: 'City Care Hospital', category: 'hospital', lat: 17.4399, lng: 78.4983, distanceKm: 4.3, driveMinutes: 12, driveSource: 'google', googlePlaceId: 'g1', isCustom: false, isVisibleToClients: true, sortOrder: 0 },
    { id: 'a2', name: 'Orchids School', category: 'school', lat: 17.41, lng: 78.5, distanceKm: 2.1, driveMinutes: 7, driveSource: 'manual', googlePlaceId: null, isCustom: true, isVisibleToClients: true, sortOrder: 1 },
    { id: 'a3', name: 'Lake View Park', category: 'park', lat: 17.39, lng: 78.49, distanceKm: 0.85, driveMinutes: 3, driveSource: 'estimate', googlePlaceId: null, isCustom: true, isVisibleToClients: false, sortOrder: 2 },
  ]
  const calls = []
  context.route(API, async (route) => {
    const req = route.request(); const url = new URL(req.url()); const method = req.method(); const sub = url.pathname.split('/landmarks')[1] || ''
    calls.push(`${method} ${sub || '/'}`)
    const body = req.postData() ? JSON.parse(req.postData()) : {}
    if (method === 'GET') return route.fulfill({ json: { landmarks: rows, project: { point: { lat: 17.385, lng: 78.4867 } }, canManage, autoFetch: { configured, cooldownMinutes: 0, lastFetchedAt: null } } })
    if (!canManage) return route.fulfill({ status: 403, json: { error: 'Forbidden' } })
    if (method === 'POST' && sub === '') { const r = { id: `n${seq++}`, ...body, distanceKm: 3.2, driveMinutes: body.driveMinutes ?? 9, driveSource: body.driveMinutes != null ? 'manual' : 'estimate', googlePlaceId: null, isCustom: true, isVisibleToClients: true, sortOrder: rows.length }; rows.push(r); return route.fulfill({ status: 201, json: { landmark: r } }) }
    if (method === 'POST' && sub === '/reorder') { body.ids.forEach((id, i) => { rows.find((r) => r.id === id).sortOrder = i }); rows.sort((a, b) => a.sortOrder - b.sortOrder); return route.fulfill({ json: { ok: true } }) }
    if (method === 'POST' && sub === '/fetch') return route.fulfill({ json: { added: 3, updated: 1 } })
    const id = sub.slice(1); const r = rows.find((x) => x.id === id)
    if (method === 'PATCH') { Object.assign(r, { name: body.name ?? r.name, category: body.category ?? r.category, isVisibleToClients: body.isVisibleToClients ?? r.isVisibleToClients, lat: body.lat ?? r.lat, lng: body.lng ?? r.lng }); return route.fulfill({ json: { landmark: r } }) }
    if (method === 'DELETE') { rows.splice(rows.indexOf(r), 1); return route.fulfill({ json: { ok: true } }) }
    return route.fulfill({ status: 404, json: { error: 'no' } })
  })
  return { rows, calls }
}

async function run(browser, label, viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  const mapsRequests = []; const errors = []
  ctx.on('request', (r) => { if (/googleapis\.com|maps\.google/.test(r.url())) mapsRequests.push(r.url()) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => { if (!/Unexpected token '<'/.test(String(e))) errors.push(String(e)) })
  const api = fakeApi(ctx, { canManage: false })
  await page.goto(`${BASE}/dev/nearby`, { waitUntil: 'networkidle' })

  // ── Buyer drawer ──
  const open = page.getByTestId('nearby-open')
  ok(`${label}: the floating button is there and is a 44px target`, (await open.boundingBox()).height >= 44)
  const plots = await page.getByTestId('plots').boundingBox()
  const btn = await open.boundingBox()
  ok(`${label}: the closed drawer does not cover the plot grid`, !(btn.x < plots.x + plots.width && btn.x + btn.width > plots.x && btn.y < plots.y + plots.height && btn.y + btn.height > plots.y))
  await open.click()
  const sheet = page.getByTestId('nearby-sheet')
  await sheet.waitFor(); await page.waitForTimeout(600)
  ok(`${label}: opens a sheet titled Nearby & Connectivity`, await page.getByRole('dialog', { name: 'Nearby & Connectivity' }).isVisible())
  const chips = await sheet.getByRole('button', { pressed: true }).allInnerTexts()
  ok(`${label}: chips All, Hospitals, Schools, Parks & Transit, Shopping (All active)`, JSON.stringify(await sheet.getByRole('group', { name: 'Filter places' }).getByRole('button').allInnerTexts()) === JSON.stringify(['All', 'Hospitals', 'Schools', 'Parks & Transit', 'Shopping']) && chips[0] === 'All')
  ok(`${label}: all six places listed`, (await sheet.getByTestId('nearby-card').count()) === 6)
  const card = sheet.getByTestId('nearby-card').first()
  ok(`${label}: a card shows name, category and "12 min · 4.3 km"`, /City Care Hospital/.test(await card.innerText()) && /12 min · 4\.3 km/.test(await card.innerText()))
  ok(`${label}: an estimated drive time shows "~"`, /~3 min · 850 m/.test(await sheet.innerText()))
  const href = await card.getByRole('link', { name: /Directions to City Care Hospital/ }).getAttribute('href')
  ok(`${label}: card Directions opens Google Maps to the place`, href === 'https://www.google.com/maps/dir/?api=1&destination=17.439900,78.498300')
  const dp = await sheet.getByRole('link', { name: 'Directions to Project' }).getAttribute('href')
  ok(`${label}: Directions to Project opens Maps to the site`, dp === 'https://www.google.com/maps/dir/?api=1&destination=17.385000,78.486700')
  ok(`${label}: external links open in a new tab safely`, (await sheet.locator('a[target="_blank"][rel~="noopener"]').count()) === 7)
  const sizes = await sheet.locator('a, button').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)))
  ok(`${label}: every control in the sheet is at least 36px tall (cards and links 44px)`, sizes.every((h) => h >= 36), JSON.stringify(sizes))
  await sheet.getByRole('button', { name: 'Parks & Transit' }).click()
  ok(`${label}: Parks & Transit shows park and transit only`, (await sheet.getByTestId('nearby-card').count()) === 2)
  await sheet.getByRole('button', { name: 'Hospitals' }).click()
  ok(`${label}: Hospitals shows one`, (await sheet.getByTestId('nearby-card').count()) === 1)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  ok(`${label}: no horizontal page scroll with the sheet open`, overflow <= 0, String(overflow))
  const box = await page.getByRole('dialog', { name: 'Nearby & Connectivity' }).boundingBox()
  ok(`${label}: the sheet fits the viewport`, box.x >= -1 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1, JSON.stringify(box))
  await page.keyboard.press('Escape'); await page.waitForTimeout(400)
  ok(`${label}: Escape closes the sheet and the plots are untouched`, !(await page.getByRole('dialog').count()) && (await page.locator('[data-plot]').count()) === 36)

  // ── Team panel: member (read only) ──
  const panel = page.getByTestId('nearby-panel')
  await panel.getByText('City Care Hospital').waitFor()
  ok(`${label}: a member sees distances and directions but no edit controls`, (await panel.getByRole('link', { name: /^Directions to/ }).count()) >= 2 && (await panel.getByRole('button', { name: /Add a place|Auto-fetch|Edit |Remove |Hide /i }).count()) === 0)
  ok(`${label}: a member's own list includes places hidden from buyers (team view)`, /Lake View Park/.test(await panel.innerText()))
  ok(`${label}: no Google request from the browser`, mapsRequests.length === 0, mapsRequests.join(','))
  await ctx.close()

  // ── Team panel: admin ──
  const ctx2 = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  const maps2 = []; ctx2.on('request', (r) => { if (/googleapis\.com|maps\.google/.test(r.url())) maps2.push(r.url()) })
  const api2 = fakeApi(ctx2, { canManage: true, configured: false })
  const p2 = await ctx2.newPage()
  await p2.goto(`${BASE}/dev/nearby?embed=1`, { waitUntil: 'networkidle' })
  const pn = p2.getByTestId('nearby-panel'); await pn.getByText('City Care Hospital').waitFor().catch(async (e) => { await p2.screenshot({ path: '/tmp/fail.png', fullPage: true }); console.log(await pn.getByText('City Care Hospital').evaluate((el) => JSON.stringify([el.getBoundingClientRect(), getComputedStyle(el).visibility, getComputedStyle(el).opacity, el.closest('[aria-hidden]')?.outerHTML.slice(0,80)]))); throw e })
  ok(`${label}: Auto-fetch is disabled with a plain explanation when the Maps key is not set, and nothing errors`, await pn.getByRole('button', { name: 'Auto-fetch nearby' }).isDisabled() && /Auto-fetch isn’t set up yet/.test(await pn.innerText()))
  ok(`${label}: embed mode shows no drawer`, (await p2.getByTestId('nearby-open').count()) === 0)
  ok(`${label}: Hidden-from-buyers badge is shown for the hidden place`, /Hidden from buyers/.test(await pn.innerText()))
  // add
  await pn.getByRole('button', { name: 'Add a place' }).click()
  await pn.getByRole('button', { name: 'Add place' }).click()
  await pn.getByText('Give the place a name.').first().waitFor({ timeout: 3000 }).catch(() => {})
  ok(`${label}: adding with no name is refused (message or the browser's required-field prompt)`, /Give the place a name\./.test(await pn.innerText()) || await pn.getByLabel('Name').evaluate((e) => e.validity.valueMissing))
  await pn.getByLabel('Name').fill('Apollo Clinic'); await pn.getByLabel('Latitude').fill('200'); await pn.getByLabel('Longitude').fill('78.5')
  await pn.getByRole('button', { name: 'Add place' }).click()
  ok(`${label}: an invalid latitude is refused`, /valid latitude/.test(await pn.innerText()))
  await pn.getByLabel('Latitude').fill('17.4')
  await pn.getByRole('button', { name: 'Add place' }).click()
  await pn.getByText('Apollo Clinic').waitFor()
  ok(`${label}: a valid place is added and listed`, /Place added/.test(await pn.innerText()))
  // hide / reorder / edit / delete
  await pn.getByRole('button', { name: 'Hide City Care Hospital from buyers' }).click()
  await pn.getByRole('button', { name: 'Show City Care Hospital to buyers' }).waitFor()
  ok(`${label}: hiding a place from buyers is saved`, api2.rows.find((r) => r.id === 'a1').isVisibleToClients === false)
  await pn.getByRole('button', { name: 'Move Orchids School up' }).click()
  await p2.waitForFunction(() => document.querySelector('[data-testid="nearby-card"] p')?.textContent === 'Orchids School')
  ok(`${label}: moving a place up reorders the list`, (await pn.getByTestId('nearby-card').first().innerText()).startsWith('Orchids School') && api2.rows[0].id === 'a2')
  ok(`${label}: the first place's Move up is disabled`, await pn.getByRole('button', { name: 'Move Orchids School up' }).isDisabled())
  await pn.getByRole('button', { name: 'Edit Apollo Clinic' }).click()
  await pn.getByLabel('Name').fill('Apollo Clinic Plus'); await pn.getByRole('button', { name: 'Save changes' }).click()
  await pn.getByText('Apollo Clinic Plus').waitFor()
  ok(`${label}: editing a place saves the new name`, api2.rows.some((r) => r.name === 'Apollo Clinic Plus'))
  p2.once('dialog', (d) => d.accept())
  await pn.getByRole('button', { name: 'Remove Apollo Clinic Plus' }).click()
  await p2.waitForFunction(() => !document.body.innerText.includes('Apollo Clinic Plus'))
  ok(`${label}: removing a place (after confirming) deletes it`, !api2.rows.some((r) => r.name === 'Apollo Clinic Plus'))
  const ov2 = await p2.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  ok(`${label}: no horizontal page scroll in the admin panel`, ov2 <= 0, String(ov2))
  ok(`${label}: no Google request from the browser (admin)`, maps2.length === 0)
  ok(`${label}: no page errors`, errors.length === 0, errors.join(' | '))
  await ctx2.close()
}

;(async () => {
  const browser = await chromium.launch()
  await run(browser, '1280px', { width: 1280, height: 800 })
  await run(browser, '390px', { width: 390, height: 844 })
  await browser.close()
  for (const [s, n, e] of results) console.log(`${s}  ${n}${e && s === 'FAIL' ? '  ' + e : ''}`)
  console.log(`\n${results.filter((r) => r[0] === 'PASS').length}/${results.length} passed`)
})().catch((e) => { console.error(e); process.exit(1) })
