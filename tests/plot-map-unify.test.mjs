// tests/plot-map-unify.test.mjs — PR 2a: one source of live plot→unit links for version and legacy maps
// (lib/plots/live-links.ts, migration 20260137), the four-step customer map page, Support / Manage tickets, and the
// phone rules for the live viewer (tap vs drag, sheet within 100dvh, translucent overlays).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }
const PAGE = 'app/(dashboard)/[orgSlug]/projects/[projectId]/map/page.tsx'

await test('migration: invoker resolver for service role only; tickets table server-only with RLS and a guard', () => {
  const m = read('supabase/migrations/20260137_plot_map_unify.sql')
  assert.match(m, /FUNCTION public\.plot_map_live_links\(p_layouts UUID\[\]\)/)
  assert.match(m, /SECURITY INVOKER/); assert.doesNotMatch(m, /SECURITY DEFINER/)
  assert.match(m, /REVOKE ALL ON FUNCTION public\.plot_map_live_links\(UUID\[\]\) FROM PUBLIC, anon, authenticated/)
  assert.match(m, /ALTER TABLE public\.plot_map_support_tickets ENABLE ROW LEVEL SECURITY/)
  assert.match(m, /REVOKE ALL ON public\.plot_map_support_tickets FROM PUBLIC, anon, authenticated/)
  assert.match(m, /'dwg'/)
})

await test('public enquiries and add-on usage read links through the resolver, not the legacy table alone', () => {
  const enq = read('app/api/public/plot-maps/[token]/enquiry/route.ts')
  assert.match(enq, /liveLinks\(db, \[map\.id\]\)/); assert.doesNotMatch(enq, /plot_layout_links/)
  assert.match(enq, /const orgId = map\.orgId/); assert.match(enq, /from\('inventory_items'\)\.select\('id'\)\.eq\('org_id', orgId\)/)
  const use = read('lib/plots/addon-usage.ts')
  assert.match(use, /liveLinks\(/); assert.doesNotMatch(use, /plot_layout_links/)
  assert.match(read('lib/plots/live-links.ts'), /rpc\('plot_map_live_links'/)
})

await test('DWG: recognised by its header, accepted, never traced', async () => {
  const M = await jiti.import(path.join(root, 'lib/plots/map-requests.ts'))
  const dwg = new Uint8Array(256); dwg.set(new TextEncoder().encode('AC1027'))
  assert.equal(M.isDwg(dwg), true)
  assert.equal(M.isDwg(new TextEncoder().encode('AC1032')), false, 'too short')
  assert.equal(M.classifyMapFile(dwg, 'site.dwg').kind, 'dwg')
  assert.equal(M.classifyMapFile(dwg, 'site.dxf').ok, false, 'extension must match')
  assert.match(M.MAP_FILE_ACCEPT, /\.dwg/)
  assert.match(read('lib/plots/map-requests.ts'), /DWG files are not traced/)
})

await test('customer page: four steps only, no drawing, versions, SVG upload or set-up checklist', () => {
  const p = read(PAGE)
  assert.match(p, /<MapStepper step=\{step\} \/>/)
  assert.match(p, /const step: MapStep = live \? 4 : openReq\?\.status === 'preview_sent' \? 3 : openReq \? 2 : 1/)
  for (const gone of ['MapDocuments', 'LayoutManager', 'SetupProgress', 'StaffDrawingAccess', 'Draw plots', '14 days'])
    assert.ok(!p.includes(gone), gone)
  assert.match(p, /<LiveMapPanel /)
  assert.match(p, /visible = all\.filter\(\(l\) => l\.status === 'published' && !floorPlanLayouts\.has\(l\.id\)\)/)
  const steps = read('components/plots/MapStepper.tsx')
  for (const s of ['Upload Blueprint', 'RE Team Building', 'Review & Approve', 'Live']) assert.ok(steps.includes(s), s)
  assert.match(steps, /aria-current=\{[^}]*'step'/)
  const v = read('app/(dashboard)/[orgSlug]/projects/[projectId]/map/versions/[versionId]/page.tsx')
  assert.doesNotMatch(v, /ShapeEditor/); assert.match(v, /redirect\(mapHref\)\n\}/)
})

await test('steps 1–3: blueprint form with scope, download while building, translucent preview with approve / changes', () => {
  const r = read('components/plots/MapSetupRequest.tsx')
  for (const s of ['Submit to RE Team', 'Approve & Publish Live', 'Request Changes', 'Phase', 'Tower', 'Floor']) assert.ok(r.includes(s), s)
  assert.match(r, /action: 'file'/)
  const route = read('app/api/plot-maps/requests/[requestId]/route.ts')
  assert.match(route, /memberMapRequestFileUrl/)
  assert.match(read('app/api/plot-maps/requests/route.ts'), /phaseName/)
})

await test('step 4: Support / Manage menu raises tickets; one open per kind; public link and prices switches', () => {
  const l = read('components/plots/LiveMapPanel.tsx')
  for (const s of ['Report block placement issue', 'Request map update', 'Request map removal', 'Add a map for another phase']) assert.ok(l.includes(s), s)
  assert.match(l, /\/api\/plot-maps\/tickets/)
  assert.match(l, /<Switch/)
  assert.doesNotMatch(l, /dangerouslySetInnerHTML/)
  const api = read('app/api/plot-maps/tickets/route.ts')
  assert.match(api, /gatePlotMapWrite/); assert.match(api, /rateLimit|limit: 10/)
  const admin = read('app/api/admin/plot-map-tickets/[ticketId]/route.ts')
  assert.match(admin, /authenticatePlatformAdmin\(\[\.\.\.CAN\.plotMapSetup\], true\)/); assert.match(admin, /logPlatformAction/)
  const q = read('app/platform/plot-maps/requests/page.tsx')
  assert.match(q, /show === 'tickets'|show=tickets/)
  assert.doesNotMatch(read('components/platform/MapTicketActions.tsx'), /unit_number|inventory/)
})

await test('phone: tap under 6 px selects, drags pan; the unit sheet fits 100dvh; overlays are translucent with a toggle', async () => {
  const G = await jiti.import(path.join(root, 'lib/plots/gesture.ts'))
  assert.equal(G.TAP_SLOP, 6)
  const pm = read('components/plots/PlotMap.tsx')
  assert.match(pm, /max-h-\[calc\(100dvh-4rem\)\]/)
  assert.match(pm, /overscroll-contain/)
  const alpha = pm.match(/export const OVERLAY_ALPHA[^{]*\{([^}]*)\}/)[1]
  for (const [k, v] of [['available', '0.24'], ['blocked', '0.42'], ['sold', '0.48']]) assert.match(alpha, new RegExp(`${k}: ${v.replace('.', '\\.')}`), k)
  assert.match(pm, /aria-pressed=\{overlay\}/); assert.match(pm, /Hide the plot colours/)
})

console.log(`plot-map-unify: ${passed} passed`)
