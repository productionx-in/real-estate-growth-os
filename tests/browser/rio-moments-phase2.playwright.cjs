// tests/browser/rio-moments-phase2.playwright.cjs — Rio Moments phase 2 in a real browser at 1280px and 390px.
// Not part of `npm test` (it needs a built app). Run:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=stub SUPABASE_SERVICE_ROLE_KEY=stub npx next build --webpack
//   VERCEL_ENV=preview <same env> npx next start -p 3111      # /dev/rio is development and preview only
//   NODE_PATH=$(npm root -g) node tests/browser/rio-moments-phase2.playwright.cjs
// The API is stubbed with a small stateful fake of the server's queue (priority order, "shown" is idempotent, dismissals are
// kept), so this checks what the browser does with it: one overlay at a time, never while someone is typing or another dialog is
// open, never twice, celebration content, confetti and its reduced-motion fallback, and layout at both widths.
const { chromium } = require('playwright')
const BASE = process.env.BASE || 'http://127.0.0.1:3111'
const results = []
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); if (!cond) process.exitCode = 1 }

const M = {
  ach: { key: 'ach_first_close', kind: 'achievement', priority: 1, periodKey: '2000-01-01', expression: 'celebrate', modal: true, confetti: true, title: 'Achievement unlocked', headline: 'First booking',
    body: 'Well done, Asha. Closed your first deal.', facts: [{ label: 'Milestone', value: '1 deals closed' }, { label: 'Reward', value: '75 points' }, { label: 'Unlocked', value: '2026-12-10' }], primary: { label: 'View achievements', action: 'link', to: 'achievements' } },
  intro: { key: 'meet_rio', kind: 'intro', priority: 2, periodKey: 'once', expression: 'present', modal: true, title: 'Meet the new Rio', body: 'Hi Asha, I have a new look.', primary: { label: 'Ask Rio something', action: 'assistant' } },
  daily: { key: 'daily_greeting', kind: 'daily', priority: 3, periodKey: '2026-12-10', expression: 'wave', modal: false, title: 'Good morning, Asha. I am here if you need a hand.', body: '', primary: { label: 'Ask Rio', action: 'assistant' } },
  prog: { key: 'prog_closed_week_75', kind: 'progress', priority: 4, periodKey: '2026-12-07', expression: 'happy', modal: false, title: 'Weekly target: 75% reached', body: '6 deals of 8 deals. 2 deals to go. 3 days left.', facts: [{ label: 'Deals closed', value: '6 / 8' }], primary: { label: 'View progress', action: 'link', to: 'performance' } },
}

/** A fake of the server's queue for ONE person: GET gives the first undelivered moment by priority; POST shown wins once. */
function fakeServer(context, list) {
  const delivered = new Set(); const log = []
  context.route('**/api/rio/moments**', async (route) => {
    const req = route.request()
    if (req.method() === 'GET') {
      const next = [...list].filter((m) => !delivered.has(m.key)).sort((a, b) => a.priority - b.priority)[0] ?? null
      return route.fulfill({ json: { moment: next, name: 'Asha Rao' } })
    }
    const key = decodeURIComponent(req.url().split('/').pop().split('?')[0]); const action = JSON.parse(req.postData() || '{}').action
    log.push(`${action}:${key}`)
    if (action === 'shown') { const fresh = !delivered.has(key); delivered.add(key); return route.fulfill({ json: { ok: true, fresh } }) }
    return route.fulfill({ json: { ok: true } })
  })
  return { delivered, log }
}

const check = async (page) => { await page.getByRole('button', { name: 'Check for a Moment' }).click() }
const overlays = (page) => page.evaluate(() => ({ dialogs: document.querySelectorAll('[role="dialog"][data-state="open"]').length, cards: document.querySelectorAll('[data-rio-card]').length }))
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

;(async () => {
  const browser = await chromium.launch()
  for (const [label, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const open = async (opts = {}) => { const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, ...opts }); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => { if (!String(e).includes("Unexpected token '<'")) errors.push(String(e)) }); return { ctx, page, errors } }

    // 1. the celebration: verified content, Rio celebrates, confetti plays, Dismiss reports and closes
    {
      const { ctx, page, errors } = await open(); const srv = fakeServer(ctx, [M.ach])
      await page.goto(BASE + '/dev/rio', { waitUntil: 'networkidle', timeout: 120000 }); await check(page)
      const dlg = page.getByRole('dialog'); await dlg.waitFor({ timeout: 8000 })
      const text = await dlg.innerText()
      ok(`${label}: celebration shows the milestone title, the person and the verified numbers`, text.includes('First booking') && /asha rao/i.test(text) && text.includes('1 deals closed') && text.includes('75 points'), text.replace(/\n/g, ' | '))
      ok(`${label}: Rio celebrates`, (await dlg.locator('svg.rio').getAttribute('data-rio')) === 'celebrate')
      const confetti = dlg.getByTestId('rio-confetti')
      ok(`${label}: confetti is there, decorative and animated`, (await confetti.locator('span').count()) === 22 && (await confetti.getAttribute('aria-hidden')) === 'true' && (await confetti.evaluate((el) => getComputedStyle(el).display)) !== 'none' && (await confetti.locator('span').first().evaluate((el) => getComputedStyle(el).animationName)) === 'rio-confetti-fall')
      await page.waitForTimeout(700) // let the entrance animation finish
      const box = await dlg.boundingBox()
      ok(`${label}: the dialog fits the screen`, box && box.x >= -1 && box.x + box.width <= vp.width + 1 && box.y >= -1 && box.y + box.height <= vp.height + 1, JSON.stringify(box))
      ok(`${label}: no horizontal overflow`, (await overflow(page)) <= 0)
      await dlg.getByRole('button', { name: 'Dismiss' }).click(); await page.waitForTimeout(400)
      ok(`${label}: Dismiss closes it and is reported`, (await page.getByRole('dialog').count()) === 0 && srv.log.includes('dismissed:ach_first_close'), srv.log.join(','))
      await check(page); await page.waitForTimeout(3500)
      ok(`${label}: a dismissed celebration never comes back`, (await overlays(page)).dialogs === 0 && srv.log.filter((l) => l === 'shown:ach_first_close').length === 1, srv.log.join(','))
      ok(`${label}: no page errors`, errors.length === 0, errors.join('|')); await ctx.close()
    }

    // 2. reduced motion: the confetti is gone, the celebration stays
    {
      const { ctx, page } = await open({ reducedMotion: 'reduce' }); fakeServer(ctx, [M.ach])
      await page.goto(BASE + '/dev/rio', { waitUntil: 'networkidle', timeout: 120000 }); await check(page)
      const dlg = page.getByRole('dialog'); await dlg.waitFor({ timeout: 8000 })
      ok(`${label}: reduced motion hides the confetti`, (await dlg.getByTestId('rio-confetti').evaluate((el) => getComputedStyle(el).display)) === 'none')
      ok(`${label}: reduced motion still shows the celebration, title and numbers`, (await dlg.innerText()).includes('First booking') && (await dlg.locator('svg.rio').getAttribute('data-rio')) === 'celebrate')
      await ctx.close()
    }

    // 3. priority queue, one at a time: P1 → P2 → P3 → P4
    {
      const { ctx, page } = await open(); const srv = fakeServer(ctx, [M.prog, M.daily, M.intro, M.ach])
      await page.goto(BASE + '/dev/rio', { waitUntil: 'networkidle', timeout: 120000 })
      const seen = []
      for (let i = 0; i < 4; i += 1) {
        await check(page)
        const target = page.locator('[role="dialog"][data-state="open"], [data-rio-card]').first(); await target.waitFor({ timeout: 8000 })
        const o = await overlays(page); ok(`${label}: only one overlay at a time (step ${i + 1})`, o.dialogs + o.cards === 1, JSON.stringify(o))
        seen.push(srv.log.filter((l) => l.startsWith('shown:')).at(-1).slice(6))
        if (o.dialogs) await page.getByRole('dialog').getByRole('button', { name: /Dismiss|Not now/ }).click(); else await page.locator('[data-rio-card]').getByRole('button', { name: 'Dismiss' }).click()
        await page.waitForTimeout(300)
      }
      ok(`${label}: moments arrive in priority order`, seen.join(',') === 'ach_first_close,meet_rio,daily_greeting,prog_closed_week_75', seen.join(','))
      await check(page); await page.waitForTimeout(3000)
      ok(`${label}: nothing is left to show afterwards`, (await overlays(page)).dialogs + (await overlays(page)).cards === 0)
      await ctx.close()
    }

    // 4. another tab or device: the same moment is shown by exactly one of them
    {
      const { ctx, page } = await open(); const srv = fakeServer(ctx, [M.ach]); const page2 = await ctx.newPage()
      await Promise.all([page.goto(BASE + '/dev/rio', { waitUntil: 'networkidle', timeout: 120000 }), page2.goto(BASE + '/dev/rio', { waitUntil: 'networkidle', timeout: 120000 })])
      await Promise.all([check(page), check(page2)]); await page.waitForTimeout(4500)
      const shownIn = (await Promise.all([page, page2].map(async (p) => (await p.getByRole('dialog').count())))).reduce((a, b) => a + b, 0)
      ok(`${label}: two tabs show a celebration once between them`, shownIn === 1 && srv.log.filter((l) => l === 'shown:ach_first_close').length >= 1, `${shownIn} ${srv.log.join(',')}`)
      await ctx.close()
    }

    // 5. never interrupt: typing in a form, or another dialog open, holds the moment back; it appears when the page is free
    {
      const { ctx, page } = await open(); const srv = fakeServer(ctx, [M.prog])
      await page.goto(BASE + '/dev/rio', { waitUntil: 'networkidle', timeout: 120000 })
      await check(page) // the click moves focus to the button; the person then starts typing in a form before Rio's check lands
      await page.evaluate(() => { const f = document.createElement('form'); f.id = 'busy-form'; f.innerHTML = '<label>Name <input id="busy-input" /></label>'; document.body.prepend(f); document.getElementById('busy-input').focus() })
      await page.waitForTimeout(4500)
      ok(`${label}: not shown, and not recorded, while someone is typing in a form`, (await overlays(page)).cards === 0 && srv.log.length === 0, srv.log.join(','))
      await page.evaluate(() => { document.getElementById('busy-input').blur(); document.getElementById('busy-form').remove(); const d = document.createElement('div'); d.id = 'other-dialog'; d.setAttribute('role', 'dialog'); d.setAttribute('data-state', 'open'); document.body.append(d) })
      await page.waitForTimeout(9500)
      ok(`${label}: not shown while another dialog is open`, (await overlays(page)).cards === 0 && srv.log.length === 0, srv.log.join(','))
      await page.evaluate(() => document.getElementById('other-dialog').remove())
      await page.locator('[data-rio-card]').waitFor({ timeout: 12000 })
      ok(`${label}: it appears once the page is free`, srv.log.join(',') === 'shown:prog_closed_week_75', srv.log.join(','))
      await ctx.close()
    }

    // 6. nudge card: concise, inside the screen, with a working View action
    {
      const { ctx, page } = await open(); fakeServer(ctx, [M.prog])
      await page.goto(BASE + '/dev/rio', { waitUntil: 'networkidle', timeout: 120000 }); await check(page)
      const card = page.locator('[data-rio-card="progress"]'); await card.waitFor({ timeout: 8000 })
      const text = await card.innerText()
      ok(`${label}: progress card is templated, has the numbers and no emoji`, text.includes('Weekly target: 75% reached') && text.includes('2 deals to go') && !/\p{Extended_Pictographic}/u.test(text), text.replace(/\n/g, ' | '))
      const box = await card.boundingBox()
      ok(`${label}: card is inside the viewport`, box && box.x >= 0 && box.x + box.width <= vp.width && box.y >= 0 && box.y + box.height <= vp.height, JSON.stringify(box))
      ok(`${label}: non-blocking (page behind is still clickable)`, (await page.getByRole('button', { name: 'Check for a Moment' }).isEnabled()) && (await page.getByRole('dialog').count()) === 0)
      await page.screenshot({ path: `/tmp/rio-p2-${label}-card.png` })
      const nav = page.waitForRequest((r) => /\/dev-\d+\/performance\?me=1/.test(r.url()), { timeout: 8000 }).then(() => true, () => false)
      await page.route('**/performance**', (r) => r.abort())
      await card.getByRole('button', { name: 'View progress' }).click()
      ok(`${label}: View goes to the person's performance page inside the workspace`, await nav)
      await ctx.close()
    }
  }
  await browser.close()
  for (const [s, n, e] of results) console.log(`${s}  ${n}${s === 'FAIL' ? `  [${e}]` : ''}`)
  console.log(`\n${results.filter((r) => r[0] === 'PASS').length}/${results.length} passed`)
})().catch((e) => { console.error(e); process.exit(1) })
