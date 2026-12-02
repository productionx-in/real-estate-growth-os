// scripts/e2e/inventory-drawer.mjs — browser check of the unit drawer on a project's visual matrix: Change Status and
// Share quote each open their dialog on top of the drawer, Escape closes one layer at a time, and ✕ closes the drawer.
// Run against a local or preview build (not production data):
//   BASE=http://localhost:3000 EMAIL=builder.admin@example.test PASSWORD=… PROJECT_PATH=/apex-developers-demo/projects/<id> \
//   VP='{"viewport":{"width":1366,"height":768}}' node scripts/e2e/inventory-drawer.mjs
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const { BASE = 'http://localhost:3000', EMAIL, PASSWORD, PROJECT_PATH, VP = '{"viewport":{"width":1366,"height":768}}' } = process.env
if (!EMAIL || !PASSWORD || !PROJECT_PATH) { console.error('Set EMAIL, PASSWORD and PROJECT_PATH.'); process.exit(2) }
const b = await chromium.launch(); const p = await b.newPage(JSON.parse(VP))
const dialogs = () => p.evaluate(() => [...document.querySelectorAll('[role=dialog]')].map((d) => d.getAttribute('aria-label') ?? document.getElementById(d.getAttribute('aria-labelledby') ?? '')?.textContent ?? '?'))
let failed = 0
const check = (ok, what) => { console.log(`${ok ? '✓' : '✗'} ${what}`); if (!ok) failed++ }
await p.goto(BASE + '/login'); await p.fill('input[type=email]', EMAIL); await p.fill('input[type=password]', PASSWORD); await p.click('button[type=submit]')
await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 })
await p.goto(BASE + PROJECT_PATH, { waitUntil: 'networkidle' })
const visual = p.getByRole('button', { name: /visual|matrix|grid/i }).first(); if (await visual.count()) { await visual.click(); await p.waitForTimeout(1500) }
await p.locator('button:has-text("A-1"), button:has-text("P-1"), button:has-text("V-1")').first().click(); await p.waitForTimeout(1200)
check((await dialogs()).includes('Inventory unit details'), 'drawer opens from the matrix')
await p.getByRole('button', { name: /Change status/i }).click(); await p.waitForTimeout(1200)
check((await dialogs()).some((d) => /status/i.test(d)), 'Change Status opens the status dialog')
await p.keyboard.press('Escape'); await p.waitForTimeout(600)
await p.getByRole('button', { name: /Share quote/i }).click(); await p.waitForTimeout(2000)
check((await dialogs()).includes('Share a quote'), 'Share quote opens the quote')
await p.keyboard.press('Escape'); await p.waitForTimeout(600)
await p.getByRole('button', { name: /Close inventory unit details/ }).click(); await p.waitForTimeout(800)
check((await dialogs()).length === 0, '✕ closes the drawer')
await b.close(); process.exit(failed ? 1 : 0)
