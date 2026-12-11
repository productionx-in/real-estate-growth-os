// tests/browser/site-attendance.playwright.cjs — site attendance (Phase B) in a real browser at 1280px and 390px.
// Not part of `npm test` (it needs a built app). Run:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=stub SUPABASE_SERVICE_ROLE_KEY=stub npx next build --webpack
//   VERCEL_ENV=preview <same env> npx next start -p 3111      # /dev/attendance is development and preview only
//   NODE_PATH=$(npm root -g) node tests/browser/site-attendance.playwright.cjs
// The API is answered by a small stateful fake, so this checks what the browser does: the check-in flow (location sent, or
// not), flags for out-of-zone / no-GPS, the approval dialog (reason rules, role-specific actions), revert warnings for records
// already with payroll, history, payroll settings and export links, bottom-sheet dialogs on a phone, touch targets, overflow.
const { chromium } = require('playwright')
const BASE = process.env.BASE || 'http://127.0.0.1:3111'
const results = []
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); if (!cond) process.exitCode = 1 }

const ME = '00000000-0000-4000-8000-0000000000aa'
const rec = (o) => ({ id: 'r' + Math.random().toString(36).slice(2, 8), org_id: 'o', profile_id: 'p-ravi', project_id: 'pj', check_in_at: '2026-12-10T04:00:00Z', check_out_at: '2026-12-10T12:00:00Z', check_in_lat: 17.38, check_in_lng: 78.48, distance_from_site_m: 40, geo_status: 'in_zone', work_note: null, approval_status: 'pending', reviewed_by: null, reviewed_at: null, review_note: null, payroll_sync_status: 'not_synced', payroll_synced_at: null, person_name: 'Ravi Nair', project_name: 'Vista North', reviewer_name: null, ...o })

function fakeApi(context, seed) {
  const state = { records: seed.map((r) => ({ ...r })), last: {}, calls: [] }
  context.route('**/api/attendance**', async (route) => {
    const req = route.request(); const url = new URL(req.url()); const p = url.pathname; const body = req.postData() ? JSON.parse(req.postData()) : {}
    state.calls.push(`${req.method()} ${p}`)
    if (req.method() === 'GET' && p === '/api/attendance') {
      if (url.searchParams.get('view') === 'mine') { const mine = state.records.filter((r) => r.profile_id === ME); return route.fulfill({ json: { records: mine, open: mine.find((r) => !r.check_out_at) ?? null } }) }
      const st = url.searchParams.get('status'); return route.fulfill({ json: { scope: 'team', records: state.records.filter((r) => r.profile_id !== ME && (!st || r.approval_status === st)) } })
    }
    if (p === '/api/attendance/check-in') {
      state.last.checkIn = body
      const r = rec({ profile_id: ME, person_name: 'Me', check_out_at: null, geo_status: body.lat != null ? 'in_zone' : 'no_gps', distance_from_site_m: body.lat != null ? 56 : null, work_note: body.workNote })
      state.records.unshift(r); return route.fulfill({ status: 201, json: { record: r, geoStatus: r.geo_status, distanceM: r.distance_from_site_m, radiusM: 300 } })
    }
    if (p === '/api/attendance/check-out') { const r = state.records.find((x) => x.profile_id === ME && !x.check_out_at); r.check_out_at = '2026-12-10T13:00:00Z'; return route.fulfill({ json: { record: r } }) }
    let m = p.match(/^\/api\/attendance\/([^/]+)\/review$/)
    if (m) {
      const r = state.records.find((x) => x.id === m[1]); state.last.review = body
      const synced = r.payroll_sync_status !== 'not_synced'; const wasPending = r.approval_status === 'pending'
      r.approval_status = body.status; r.review_note = body.reason ?? null; r.reviewer_name = 'Reviewer'
      if (synced && body.status !== 'approved') r.payroll_sync_status = 'reverted_needs_sync'
      return route.fulfill({ json: { record: r, event: wasPending ? (body.status === 'approved' ? 'approved' : 'rejected') : 'reverted', payrollNeedsUpdate: r.payroll_sync_status === 'reverted_needs_sync' } })
    }
    m = p.match(/^\/api\/attendance\/([^/]+)\/audit$/)
    if (m) return route.fulfill({ json: { trail: [{ id: 't1', event: 'check_in', actor_name: 'Ravi Nair', created_at: '2026-12-10T04:00:00Z' }, { id: 't2', event: 'approved', actor_name: 'Meera Shah', reason: 'Looks right', created_at: '2026-12-10T14:00:00Z' }] } })
    if (p === '/api/attendance/payroll') { state.last.payroll = body; return route.fulfill({ json: { config: { provider: body.provider, webhookEnabled: body.webhookEnabled, employeeIdField: body.employeeIdField, timezone: body.timezone } } }) }
    return route.fulfill({ status: 404, json: { error: 'unexpected' } })
  })
  return state
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
const inViewport = (box, vp) => box && box.x >= -1 && box.x + box.width <= vp.width + 1 && box.y >= -1 && box.y + box.height <= vp.height + 1

;(async () => {
  const browser = await chromium.launch()
  for (const [label, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const open = async (role, seed, opts = {}) => {
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, ...opts }); const page = await ctx.newPage(); const errors = []
      page.on('pageerror', (e) => { if (!String(e).includes("Unexpected token '<'")) errors.push(String(e)) }); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })
      const api = fakeApi(ctx, seed); await page.goto(`${BASE}/dev/attendance?role=${role}`, { waitUntil: 'networkidle', timeout: 120000 }); return { ctx, page, errors, api }
    }

    // 1. salesperson: location sent, flagged states, check-out, no review/payroll tabs
    {
      const { ctx, page, errors, api } = await open('sales_exec', [rec({ profile_id: ME, person_name: 'Me', approval_status: 'approved', reviewer_name: 'Meera Shah', review_note: 'Good' })], { geolocation: { latitude: 17.385, longitude: 78.4867, accuracy: 15 }, permissions: ['geolocation'] })
      ok(`${label}: salesperson sees only “My attendance”`, (await page.getByRole('tab').count()) === 1)
      ok(`${label}: an approved record shows its status and the reviewer’s note`, (await page.getByText('Approved').first().isVisible()) && (await page.getByText('Meera Shah: Good').isVisible()))
      const btn = page.getByRole('button', { name: 'Check in' }); const bb = await btn.boundingBox()
      ok(`${label}: check-in button is a 44px target`, bb.height >= 44, JSON.stringify(bb))
      await page.getByLabel('Work note').fill('Site walk with surveyor'); await btn.click()
      await page.getByText('You are checked in at').waitFor({ timeout: 8000 })
      ok(`${label}: the phone’s location and note were sent; geo status is never sent`, api.last.checkIn.lat === 17.385 && api.last.checkIn.lng === 78.4867 && api.last.checkIn.workNote === 'Site walk with surveyor' && !('geoStatus' in api.last.checkIn), JSON.stringify(api.last.checkIn))
      ok(`${label}: on-site confirmation`, await page.getByText('Checked in. You are on site.').isVisible())
      await page.getByRole('button', { name: 'Check out' }).click(); await page.getByText('Checked out. Waiting for your manager').waitFor({ timeout: 8000 })
      ok(`${label}: after check-out the new record is pending`, (await page.getByText('Pending').count()) >= 1)
      ok(`${label}: no overflow; no console errors`, (await overflow(page)) <= 0 && errors.length === 0, errors.join(' | ') || String(await overflow(page)))
      await ctx.close()
    }

    // 2. location refused: still checks in, flagged "No location"
    {
      const { ctx, page, errors, api } = await open('sales_exec', [], { permissions: [] })
      await page.getByRole('button', { name: 'Check in' }).click(); await page.getByText('You are checked in at').waitFor({ timeout: 12000 })
      ok(`${label}: without a location the check-in still works and is flagged`, api.last.checkIn.lat == null && (await page.getByText('Checked in without a location').isVisible()) && (await page.getByText('No location').first().isVisible()))
      ok(`${label}: no console errors`, errors.length === 0, errors.join(' | '))
      await ctx.close()
    }

    // 3. manager: approvals queue, flags, reason rules, no revert rights, no payroll tab
    {
      const seed = [rec({ id: 'far', geo_status: 'out_of_zone', distance_from_site_m: 2200, person_name: 'Asha Rao' }), rec({ id: 'nogps', geo_status: 'no_gps', distance_from_site_m: null, check_in_lat: null, check_in_lng: null, person_name: 'Kiran Das' }), rec({ id: 'done', approval_status: 'approved', person_name: 'Old Approved', reviewer_name: 'Meera Shah' })]
      const { ctx, page, errors, api } = await open('manager', seed)
      ok(`${label}: manager has Approvals but not Payroll`, (await page.getByRole('tab', { name: 'Approvals' }).isVisible()) && (await page.getByRole('tab', { name: 'Payroll' }).count()) === 0)
      await page.getByRole('tab', { name: 'Approvals' }).click(); await page.getByText('Asha Rao').waitFor({ timeout: 8000 })
      ok(`${label}: out-of-zone shows the distance; no-GPS is labelled; team scope shown`, (await page.getByText('Outside site zone · 2.2 km away').isVisible()) && (await page.getByText('No location').first().isVisible()) && (await page.getByText('Your team').isVisible()))
      await page.getByRole('button', { name: 'Reject', exact: true }).first().click()
      const dlg = page.getByRole('dialog'); await dlg.waitFor()
      ok(`${label}: rejecting warns about the flag and needs a reason`, (await dlg.getByText('outside the site zone').isVisible()) && (await dlg.getByRole('button', { name: 'Confirm' }).isDisabled()))
      await page.waitForTimeout(700) // let the entrance animation finish
      const box = await dlg.boundingBox(); ok(`${label}: dialog fits the screen (${label === 'phone' ? 'bottom sheet' : 'centred'})`, inViewport(box, vp) && (label !== 'phone' || Math.abs(box.y + box.height - vp.height) <= 2), JSON.stringify(box))
      await dlg.getByLabel(/Reason/).fill('Not at the site'); await dlg.getByRole('button', { name: 'Confirm' }).click(); await page.getByText('Rejected.').waitFor({ timeout: 8000 })
      ok(`${label}: the rejection and its reason reached the server`, api.last.review.status === 'rejected' && api.last.review.reason === 'Not at the site')
      await page.getByRole('button', { name: 'Approved', exact: true }).click(); await page.getByText('Old Approved').waitFor()
      ok(`${label}: a manager cannot revert an approved record`, (await page.getByRole('button', { name: /Revert/ }).count()) === 0 && (await page.getByRole('button', { name: 'Approve', exact: true }).count()) === 0)
      await page.getByRole('button', { name: 'History' }).first().click(); await page.getByText('Looks right').waitFor()
      ok(`${label}: history lists who did what`, (await page.getByText('Meera Shah').count()) >= 1 && (await page.getByText('Checked in').count()) >= 1)
      ok(`${label}: no overflow; no console errors`, (await overflow(page)) <= 0 && errors.length === 0, errors.join(' | ') || String(await overflow(page)))
      await ctx.close()
    }

    // 4. admin: revert with reason and a payroll warning; payroll tab and export links
    {
      const seed = [rec({ id: 'sent', approval_status: 'approved', payroll_sync_status: 'synced', person_name: 'Vikram Rao', reviewer_name: 'Meera Shah' })]
      const { ctx, page, errors, api } = await open('admin', seed)
      await page.getByRole('tab', { name: 'Approvals' }).click(); await page.getByRole('button', { name: 'Approved', exact: true }).click(); await page.getByText('Vikram Rao').waitFor({ timeout: 8000 })
      ok(`${label}: admin sees revert actions and the payroll status`, (await page.getByRole('button', { name: 'Revert to rejected' }).isVisible()) && (await page.getByRole('button', { name: 'Revert to pending' }).isVisible()) && (await page.getByText('Sent to payroll').isVisible()))
      await page.getByRole('button', { name: 'Revert to pending' }).click(); const dlg = page.getByRole('dialog'); await dlg.waitFor()
      ok(`${label}: revert warns that payroll already has it and demands a reason`, (await dlg.getByText('already sent to payroll').isVisible()) && (await dlg.getByRole('button', { name: 'Confirm' }).isDisabled()))
      await dlg.getByLabel(/Reason/).fill('Approved the wrong person'); await dlg.getByRole('button', { name: 'Confirm' }).click()
      await page.getByText('payroll needs the correction').waitFor({ timeout: 8000 })
      ok(`${label}: the revert is sent and the record is flagged for payroll correction`, api.last.review.status === 'pending' && api.last.review.reason === 'Approved the wrong person')
      await page.getByRole('button', { name: 'All', exact: true }).click(); await page.getByText('Reverted — payroll needs update').waitFor({ timeout: 8000 })
      ok(`${label}: “Payroll corrected” is offered to the admin`, await page.getByRole('button', { name: 'Payroll corrected' }).isVisible())

      await page.getByRole('tab', { name: 'Payroll' }).click(); await page.getByText('Choose and save a payroll system first.').waitFor()
      ok(`${label}: export is disabled until a payroll system is chosen`, (await page.getByRole('link', { name: /Download/ }).count()) === 0)
      await page.getByLabel('Payroll system').selectOption('keka'); await page.getByRole('button', { name: 'Save settings' }).click(); await page.getByText('Saved.').waitFor()
      ok(`${label}: settings are saved`, api.last.payroll.provider === 'keka' && api.last.payroll.webhookEnabled === true)
      const csv = await page.getByRole('link', { name: 'Download CSV' }).getAttribute('href'), xlsx = await page.getByRole('link', { name: 'Download XLSX' }).getAttribute('href')
      ok(`${label}: CSV and XLSX export links (approved only, marks queued)`, /format=csv/.test(csv) && /format=xlsx/.test(xlsx) && /markQueued=1/.test(csv), csv)
      ok(`${label}: no overflow; no console errors`, (await overflow(page)) <= 0 && errors.length === 0, errors.join(' | ') || String(await overflow(page)))
      await ctx.close()
    }

    // 5. read-only: cannot check in
    {
      const { ctx, page } = await open('readonly', [])
      ok(`${label}: a read-only member cannot check in`, (await page.getByRole('button', { name: 'Check in' }).count()) === 0 && (await page.getByText('Your role cannot record site attendance.').isVisible()))
      await ctx.close()
    }
  }
  await browser.close()
  for (const [s, n, e] of results) console.log(s, n, e && s === 'FAIL' ? `— ${e}` : '')
  const fails = results.filter((r) => r[0] === 'FAIL').length
  console.log(`\n${results.length - fails}/${results.length} passed`)
})().catch((e) => { console.error(e); process.exit(1) })
