// tests/browser/satellite-alignment.playwright.cjs — four-corner satellite alignment (Phase C) in a real browser at 1280px
// and 390px. Not part of `npm test` (it needs a built app). Run:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=stub SUPABASE_SERVICE_ROLE_KEY=stub npx next build --webpack
//   VERCEL_ENV=preview <same env> npx next start -p 3111      # /dev/satellite is development and preview only
//   NODE_PATH=$(npm root -g) node tests/browser/satellite-alignment.playwright.cjs
// Imagery tiles and the save call are answered by the test, so this checks what the browser does: Masterplan loads with no
// Leaflet and no tile request; Satellite loads it on demand; plots stay selectable (details + cost estimate); filters dim
// plots; the alignment tool (coordinates, saved places, four pins by mouse and keyboard, opacity, validation, save, remove);
// Esri attribution; 44px touch targets on a phone; no console errors; no horizontal overflow.
const { chromium } = require('playwright')
const BASE = process.env.BASE || 'http://127.0.0.1:3111'
const results = []
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); if (!cond) process.exitCode = 1 }
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

async function open(browser, vp, url) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 }); const page = await ctx.newPage(); const errors = []; const tiles = []; const saves = []
  page.on('pageerror', (e) => { if (!String(e).includes("Unexpected token '<'")) errors.push(String(e)) })
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await ctx.route('**/server.arcgisonline.com/**', (route) => { tiles.push(route.request().url()); route.fulfill({ status: 200, contentType: 'image/png', body: PNG }) })
  await ctx.route('**/api/dev-satellite', async (route) => { const b = JSON.parse(route.request().postData() || '{}'); saves.push(b); route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ layout: {} }) }) })
  await page.goto(`${BASE}${url}`, { waitUntil: 'networkidle', timeout: 120000 })
  return { ctx, page, errors, tiles, saves }
}
const hasLeaflet = (page) => page.evaluate(() => typeof window.L !== 'undefined')

;(async () => {
  const browser = await chromium.launch()
  for (const [label, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const phone = vp.width < 500

    // 1. Pinned layout: Masterplan is instant (no Leaflet, no tiles); Satellite loads on demand.
    {
      const { ctx, page, errors, tiles } = await open(browser, vp, '/dev/satellite')
      const group = page.getByRole('group', { name: 'Map view' })
      ok(`[${label}] switch shows Masterplan | Satellite when the layout is pinned`, (await group.getByRole('button').allTextContents()).map((s) => s.trim().toLowerCase()).join('|') === 'masterplan|satellite')
      ok(`[${label}] Masterplan is the default view`, (await group.getByRole('button', { name: 'Masterplan' }).getAttribute('aria-pressed')) === 'true')
      ok(`[${label}] Masterplan paints with no Leaflet loaded and no imagery requested`, !(await hasLeaflet(page)) && tiles.length === 0 && (await page.locator('svg[aria-label="Plot layout"] [data-plot]').count()) > 20)
      if (phone) { const b = await group.getByRole('button', { name: 'Satellite' }).boundingBox(); ok(`[${label}] switch buttons are 44px+ tall`, b && b.height >= 43.5, String(b && b.height)) }
      await page.locator('svg[aria-label="Plot layout"] [data-plot]').first().click()
      ok(`[${label}] a plot opens its details on the Masterplan`, (await page.getByText(/Full cost estimate/).count()) === 1)
      await page.getByRole('button', { name: 'Close' }).click() // the phone's bottom sheet covers the switch while a plot is open
      await page.getByRole('button', { name: 'Satellite' }).click()
      await page.getByRole('region', { name: 'Plot layout on satellite imagery' }).waitFor({ timeout: 20000 })
      await page.waitForTimeout(1200)
      ok(`[${label}] Satellite loads Leaflet only now, and requests Esri tiles`, (await hasLeaflet(page)) && tiles.length > 0 && tiles.every((u) => u.includes('World_Imagery')))
      ok(`[${label}] standard Esri attribution is shown on the imagery`, /Esri/.test(await page.locator('.leaflet-control-attribution').innerText()))
      const m = await page.evaluate(() => { const s = document.querySelector('.leaflet-overlay-pane svg'); return s ? s.style.transform : '' })
      ok(`[${label}] the drawing is placed by a four-corner projective transform`, /^matrix3d\((?:[-\d.e]+,\s*){15}[-\d.e]+\)$/.test(m), m.slice(0, 60))
      const n = await page.locator('.leaflet-overlay-pane svg [data-plot]').count()
      ok(`[${label}] every plot is on the satellite map`, n > 20, String(n))
      ok(`[${label}] opacity of the plots follows the saved setting (85%)`, (await page.evaluate(() => document.querySelector('.leaflet-overlay-pane svg').style.opacity)) === '0.85')
      // Select on satellite → same details panel with the cost estimate.
      await page.locator('.leaflet-overlay-pane svg [data-plot]').nth(5).click({ force: true })
      await page.waitForTimeout(500)
      const hasCost = (await page.getByText(/Full cost estimate/).count()) === 1
      ok(`[${label}] tapping a plot on satellite opens the same details and cost estimate`, hasCost)
      const sheet = page.locator('aside[aria-live="polite"]'); const sb = await sheet.boundingBox()
      ok(`[${label}] the plot panel is inside the screen${phone ? ' (bottom sheet)' : ''}`, sb && sb.x >= -1 && sb.x + sb.width <= vp.width + 1 && (!phone || sb.y + sb.height <= vp.height + 1), JSON.stringify(sb))
      const selStroke = await page.evaluate(() => { const e = [...document.querySelectorAll('.leaflet-overlay-pane svg [data-plot]')].find((x) => x.style.strokeWidth === '3'); return !!e })
      ok(`[${label}] the selected plot is outlined on the satellite`, selStroke)
      // Status filter dims plots in place (the phone's bottom sheet is closed first: it covers the filters).
      await page.getByRole('button', { name: 'Close' }).click()
      const before = await page.evaluate(() => [...document.querySelectorAll('.leaflet-overlay-pane svg [data-plot]')].filter((e) => e.style.fillOpacity === '0.06').length)
      await page.getByRole('button', { name: /^Sold/ }).click()
      await page.waitForTimeout(300)
      const after = await page.evaluate(() => [...document.querySelectorAll('.leaflet-overlay-pane svg [data-plot]')].filter((e) => e.style.fillOpacity === '0.06').length)
      ok(`[${label}] switching a status off dims those plots on the satellite`, before === 0 && after > 0, `${before} -> ${after}`)
      ok(`[${label}] Satellite has no horizontal overflow`, (await overflow(page)) <= 1, String(await overflow(page)))
      // Back to Masterplan.
      await page.getByRole('button', { name: 'Masterplan' }).click()
      await page.locator('svg[aria-label="Plot layout"] [data-plot]').first().waitFor()
      ok(`[${label}] switching back shows the Masterplan again`, (await page.getByRole('region', { name: 'Plot layout on satellite imagery' }).count()) === 0)
      ok(`[${label}] no console errors on the map page`, errors.length === 0, errors.join(' | ').slice(0, 300))
      await ctx.close()
    }

    // 2. No pin → no switch, and never any Leaflet.
    {
      const { ctx, page, errors, tiles } = await open(browser, vp, '/dev/satellite?view=plain')
      ok(`[${label}] an unpinned layout has no Masterplan | Satellite switch`, (await page.getByRole('group', { name: 'Map view' }).count()) === 0)
      ok(`[${label}] and loads no Leaflet or imagery`, !(await hasLeaflet(page)) && tiles.length === 0)
      ok(`[${label}] no overflow / console errors (unpinned)`, (await overflow(page)) <= 1 && errors.length === 0, errors.join(' | ').slice(0, 200))
      await ctx.close()
    }

    // 3. The alignment tool: loads only when opened; free place search; four pins; validation; save.
    {
      const { ctx, page, errors, tiles, saves } = await open(browser, vp, '/dev/satellite?view=editor')
      ok(`[${label}] the tool is collapsed and loads no Leaflet until opened`, !(await hasLeaflet(page)) && tiles.length === 0 && (await page.getByRole('button', { name: 'Align on satellite' }).count()) === 1)
      await page.getByRole('button', { name: 'Align on satellite' }).click()
      await page.getByRole('region', { name: 'Plot layout on satellite imagery' }).waitFor({ timeout: 20000 })
      await page.waitForTimeout(1200)
      ok(`[${label}] four corner pins (NW NE SE SW) appear`, (await page.locator('.leaflet-marker-icon').allInnerTexts()).map((s) => s.trim()).sort().join(',') === 'NE,NW,SE,SW')
      const pb = await page.locator('.leaflet-marker-icon').first().boundingBox()
      ok(`[${label}] pins are 44px touch targets`, pb && pb.width >= 43.5 && pb.height >= 43.5, JSON.stringify(pb))
      const centreText = async () => (await page.locator('p', { hasText: /Centre -?\d/ }).innerText()).replace(/.*Centre /s, '').trim()
      ok(`[${label}] starts centred on the project location`, (await centreText()) === '17.44010, 78.34890', await centreText())
      // Manual coordinates.
      await page.getByLabel('Go to coordinates').fill('17.45, 78.35'); await page.getByRole('button', { name: 'Go', exact: true }).click(); await page.waitForTimeout(400)
      ok(`[${label}] typed coordinates move the layout there`, (await centreText()) === '17.45000, 78.35000', await centreText())
      await page.getByLabel('Go to coordinates').fill('somewhere nice'); await page.getByRole('button', { name: 'Go', exact: true }).click()
      ok(`[${label}] text that is not coordinates is refused with a clear message`, (await page.getByRole('alert').filter({ hasText: 'latitude and longitude' }).count()) === 1)
      // Saved places (free search): project location + landmarks.
      const opts = await page.getByLabel('Or jump to a saved place').locator('option').allTextContents()
      ok(`[${label}] saved place list: project location and landmarks only`, opts.join('|') === 'Choose a place…|Project location|Metro station|Outer Ring Road exit', opts.join('|'))
      await page.getByLabel('Or jump to a saved place').selectOption({ label: 'Metro station' }); await page.waitForTimeout(400)
      ok(`[${label}] jumping to a landmark recentres the layout`, (await centreText()) === '17.44550, 78.35120', await centreText())
      // Opacity.
      const slider = page.getByRole('slider', { name: 'Plot opacity' })
      ok(`[${label}] opacity slider starts at 85% with a 10–100% range`, (await slider.inputValue()) === '85' && (await slider.getAttribute('min')) === '10' && (await slider.getAttribute('max')) === '100')
      await slider.fill('40'); await page.waitForTimeout(200)
      ok(`[${label}] opacity changes the plots live`, (await page.evaluate(() => document.querySelector('.leaflet-overlay-pane svg').style.opacity)) === '0.4')
      // Pins by mouse: drag NW a little → still valid, centre moves.
      const nw = page.locator('.leaflet-marker-icon', { hasText: 'NW' }); const nb = await nw.boundingBox()
      const c0 = await centreText()
      await page.mouse.move(nb.x + nb.width / 2, nb.y + nb.height / 2); await page.mouse.down(); await page.mouse.move(nb.x + nb.width / 2 - 60, nb.y + nb.height / 2 - 60, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(400)
      const nb2 = await nw.boundingBox()
      ok(`[${label}] dragging a pin moves it and reshapes the placement`, nb2.x < nb.x - 40 && nb2.y < nb.y - 40 && (await centreText()) !== c0, `${c0} -> ${await centreText()}`)
      // Keyboard: arrow keys nudge a focused pin.
      const se = page.locator('.leaflet-marker-icon', { hasText: 'SE' }); await se.focus(); const c1 = await centreText(); await page.keyboard.press('Shift+ArrowRight'); await page.waitForTimeout(300)
      ok(`[${label}] arrow keys nudge a focused pin`, (await centreText()) !== c1, `${c1} -> ${await centreText()}`)
      // Save sends four corners + opacity.
      await page.getByRole('button', { name: 'Save alignment' }).click(); await page.waitForTimeout(500)
      const body = saves[saves.length - 1] || {}
      ok(`[${label}] Save sends all four corners and the opacity`, body.satelliteCorners && ['nw', 'ne', 'se', 'sw'].every((k) => typeof body.satelliteCorners[k]?.lat === 'number' && typeof body.satelliteCorners[k]?.lng === 'number') && body.satelliteOpacity === 0.4 && body.orgId, JSON.stringify(body).slice(0, 160))
      ok(`[${label}] and confirms it`, (await page.getByRole('status').filter({ hasText: 'Saved.' }).count()) === 1)
      // Validation: drag NW onto SE → crossed/duplicate → refused, Save disabled.
      const nw2 = await page.locator('.leaflet-marker-icon', { hasText: 'NW' }).boundingBox(); const se2 = await page.locator('.leaflet-marker-icon', { hasText: 'SE' }).boundingBox()
      await page.mouse.move(nw2.x + nw2.width / 2, nw2.y + nw2.height / 2); await page.mouse.down(); await page.mouse.move(se2.x + se2.width / 2 + 3, se2.y + se2.height / 2 + 3, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(400)
      const alertTxt = await page.getByRole('alert').filter({ hasText: /corner|ground|cross|round/ }).allInnerTexts()
      ok(`[${label}] impossible corners are explained and cannot be saved`, alertTxt.length > 0 && (await page.getByRole('button', { name: 'Save alignment' }).isDisabled()), alertTxt.join(' / '))
      await page.getByRole('button', { name: 'Reset' }).click(); await page.waitForTimeout(400)
      ok(`[${label}] Reset puts the layout back where it started`, (await centreText()) === '17.44010, 78.34890', await centreText())
      ok(`[${label}] no overflow in the tool`, (await overflow(page)) <= 1, String(await overflow(page)))
      ok(`[${label}] no console errors in the tool`, errors.length === 0, errors.join(' | ').slice(0, 300))
      await ctx.close()
    }

    // 4. Already pinned: Adjust / Remove.
    {
      const { ctx, page, errors, saves } = await open(browser, vp, '/dev/satellite?view=saved')
      await page.getByRole('button', { name: 'Adjust alignment' }).click()
      await page.getByRole('region', { name: 'Plot layout on satellite imagery' }).waitFor({ timeout: 20000 })
      ok(`[${label}] a saved pin loads at its saved opacity (60%)`, (await page.getByRole('slider', { name: 'Plot opacity' }).inputValue()) === '60')
      ok(`[${label}] nothing to save until something changes`, await page.getByRole('button', { name: 'Save alignment' }).isDisabled())
      page.once('dialog', (d) => d.accept())
      await page.getByRole('button', { name: 'Remove' }).click(); await page.waitForTimeout(500)
      ok(`[${label}] Remove sends a null pin`, saves.length === 1 && saves[0].satelliteCorners === null, JSON.stringify(saves))
      ok(`[${label}] no console errors (saved pin)`, errors.length === 0, errors.join(' | ').slice(0, 200))
      await ctx.close()
    }
  }
  await browser.close()
  const w = Math.max(...results.map((r) => r[1].length))
  for (const [s, n, e] of results) console.log(`${s}  ${n.padEnd(w)}  ${e}`)
  const f = results.filter((r) => r[0] === 'FAIL').length
  console.log(`\n${results.length - f}/${results.length} checks passed`)
})().catch((e) => { console.error(e); process.exit(1) })
