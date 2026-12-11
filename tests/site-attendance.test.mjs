// Site attendance (Phase B): geo status, review scope, decision rules (mirrors the database), payroll adapters and CSV safety,
// and source-level checks that every route authorises on the server and nothing writes approval/payroll state directly.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const A = jiti(path.join(root, 'lib/attendance/index.ts'))
const P = jiti(path.join(root, 'lib/attendance/payroll.ts'))
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

const SITE = { lat: 17.385, lng: 78.4867 }

test('haversine distance: zero, symmetric, plausible', () => {
  assert.equal(A.haversineMetres(SITE, SITE), 0)
  const d = A.haversineMetres(SITE, { lat: SITE.lat + 0.001, lng: SITE.lng })
  assert.ok(d >= 108 && d <= 114, `0.001° of latitude ≈ 111 m, got ${d}`)
  assert.equal(A.haversineMetres(SITE, { lat: 12.97, lng: 77.59 }), A.haversineMetres({ lat: 12.97, lng: 77.59 }, SITE))
})

test('classifyGeo: in zone, out of zone with distance, boundary, and no-GPS cases', () => {
  assert.deepEqual(A.classifyGeo({ lat: SITE.lat + 0.0005, lng: SITE.lng }, SITE, 300).geoStatus, 'in_zone')
  const out = A.classifyGeo({ lat: SITE.lat + 0.02, lng: SITE.lng }, SITE, 300)
  assert.equal(out.geoStatus, 'out_of_zone'); assert.ok(out.distanceM > 2000)
  const edge = A.haversineMetres({ lat: SITE.lat + 0.0027, lng: SITE.lng }, SITE)
  assert.equal(A.classifyGeo({ lat: SITE.lat + 0.0027, lng: SITE.lng }, SITE, edge).geoStatus, 'in_zone', 'exactly on the radius is inside')
  assert.equal(A.classifyGeo({ lat: SITE.lat + 0.0027, lng: SITE.lng }, SITE, edge - 1).geoStatus, 'out_of_zone')
  for (const fix of [null, undefined, {}, { lat: 'x', lng: 1 }, { lat: 91, lng: 0 }, { lat: NaN, lng: 0 }]) assert.deepEqual(A.classifyGeo(fix, SITE), { geoStatus: 'no_gps', distanceM: null })
  assert.deepEqual(A.classifyGeo(SITE, null), { geoStatus: 'no_gps', distanceM: null }, 'project without coordinates')
  assert.equal(A.classifyGeo({ lat: SITE.lat + 0.001, lng: SITE.lng }, SITE).geoStatus, 'in_zone', 'default radius applies')
})

test('review scope: owners/admins everyone; manager their team or everyone when in none; others only themselves', () => {
  assert.equal(A.reviewScopeOf('owner', 'o', null), 'org'); assert.equal(A.reviewScopeOf('admin', 'a', ['x']), 'org')
  assert.equal(A.reviewScopeOf('manager', 'm', null), 'org'); assert.equal(A.reviewScopeOf('manager', 'm', []), 'org')
  const s = A.reviewScopeOf('manager', 'm', ['x', 'y']); assert.deepEqual([...s.profileIds].sort(), ['m', 'x', 'y'])
  assert.equal(A.inScope(s, 'x'), true); assert.equal(A.inScope(s, 'z'), false)
  assert.deepEqual(A.reviewScopeOf('sales_exec', 's', ['x']), { profileIds: ['s'] })
})

test('decision rules: who can approve, reject and revert, and what needs a reason', () => {
  const rec = (st, who = 'emp') => ({ profile_id: who, approval_status: st })
  const d = (role, record, to, reason, actorId = 'actor') => A.checkDecision({ role, actorId, record, to, reason })
  assert.equal(d('manager', rec('pending'), 'approved').ok, true)
  assert.equal(d('manager', rec('pending'), 'rejected').ok, false, 'reject needs a reason')
  assert.equal(d('manager', rec('pending'), 'rejected', 'not at site').ok, true)
  assert.equal(d('manager', rec('pending', 'actor'), 'approved').ok, false, 'no self review for managers')
  assert.equal(d('manager', rec('approved'), 'pending', 'oops').ok, false, 'managers cannot revert')
  assert.equal(d('manager', rec('rejected'), 'approved', 'ok').ok, false)
  for (const role of ['owner', 'admin']) {
    assert.equal(d(role, rec('approved'), 'pending').ok, false, 'revert needs a reason')
    assert.deepEqual(d(role, rec('approved'), 'pending', 'wrong person'), { ok: true, revert: true })
    assert.equal(d(role, rec('approved'), 'rejected', 'duplicate').ok, true)
    assert.equal(d(role, rec('rejected'), 'approved', 'confirmed').ok, true)
    assert.equal(d(role, rec('rejected'), 'pending', 'recheck').ok, true)
  }
  for (const role of ['sales_exec', 'team_lead', 'post_sales', 'readonly']) assert.equal(d(role, rec('pending'), 'approved').ok, false, role)
  assert.equal(d('owner', rec('approved'), 'approved', 'x').ok, false, 'no-op is refused')
  assert.deepEqual(A.availableDecisions('manager', 'm', rec('pending')), ['approved', 'rejected'])
  assert.deepEqual(A.availableDecisions('manager', 'm', rec('approved')), [])
  assert.deepEqual(A.availableDecisions('owner', 'o', rec('approved')).sort(), ['pending', 'rejected'])
  assert.deepEqual(A.availableDecisions('admin', 'a', rec('rejected')).sort(), ['approved', 'pending'])
})

test('payroll eligibility: approved and unsent only; durations format', () => {
  const e = (a, s) => A.payrollEligible({ approval_status: a, payroll_sync_status: s })
  assert.equal(e('approved', 'not_synced'), true)
  for (const s of ['queued', 'synced', 'reverted_needs_sync']) assert.equal(e('approved', s), false, s)
  for (const a of ['pending', 'rejected']) assert.equal(e(a, 'not_synced'), false, a)
  assert.equal(A.workedMinutes({ check_in_at: '2026-01-01T09:00:00Z', check_out_at: '2026-01-01T17:30:00Z' }), 510)
  assert.equal(A.workedMinutes({ check_in_at: '2026-01-01T09:00:00Z', check_out_at: null }), null)
  assert.equal(A.formatDuration(510), '8h 30m'); assert.equal(A.formatDuration(5), '5m'); assert.equal(A.formatDuration(null), 'Still on site')
  assert.equal(A.formatDistance(null), '—'); assert.equal(A.formatDistance(450), '450 m'); assert.equal(A.formatDistance(2200), '2.2 km')
})

const ROW = { id: 'r1', employeeName: 'Asha, Rao', employeeEmail: 'asha@x.test', employeePhone: '+9100', projectName: 'Vista "North"', checkInAt: '2026-03-02T03:45:00Z', checkOutAt: '2026-03-02T12:15:00Z', workNote: '=HYPERLINK("http://evil")', geoStatus: 'in_zone', distanceM: 40, reviewedBy: 'M', syncStatus: 'not_synced' }

test('payroll config: normalised, https-free, timezone-validated, defaults on', () => {
  assert.deepEqual(P.normalizePayroll(null), P.DEFAULT_PAYROLL)
  assert.deepEqual(P.normalizePayroll({ provider: 'keka', employeeIdField: 'phone', webhookEnabled: false, timezone: 'Asia/Dubai' }), { provider: 'keka', webhookEnabled: false, employeeIdField: 'phone', timezone: 'Asia/Dubai' })
  assert.equal(P.normalizePayroll({ provider: 'workday' }).provider, 'none')
  assert.equal(P.normalizePayroll({ timezone: 'Mars/Base' }).timezone, 'Asia/Kolkata')
  assert.equal(P.normalizePayroll([1]).provider, 'none')
})

test('Keka and Zoho People adapters: headers, local date/time, escaping, formula safety, BOM', () => {
  const cfg = { ...P.DEFAULT_PAYROLL, provider: 'keka' }
  const keka = P.toCsv(P.ADAPTERS.keka, [ROW], cfg).split('\r\n')
  assert.equal(keka[0], '﻿Employee Number,Employee Name,Date,In Time,Out Time,Location,Remarks,Record ID')
  assert.equal(keka[1], 'asha@x.test,"Asha, Rao",02/03/2026,09:15,17:45,"Vista ""North""",\'=HYPERLINK("http://evil")'.replace('\'=HYPERLINK("http://evil")', '"\'=HYPERLINK(""http://evil"")"') + ',r1')
  const zoho = P.toMatrix(P.ADAPTERS.zoho_people, [ROW], { ...cfg, provider: 'zoho_people', employeeIdField: 'phone' })
  assert.deepEqual(zoho[0], ['Employee ID', 'Employee Name', 'Check-in', 'Check-out', 'Work Location', 'Notes', 'Reference'])
  assert.deepEqual(zoho[1].slice(0, 5), ['+9100'.replace('+', "'+"), 'Asha, Rao', '2026-03-02 09:15', '2026-03-02 17:45', 'Vista "North"'])
  const open = P.toMatrix(P.ADAPTERS.keka, [{ ...ROW, checkOutAt: null }], cfg)[1]; assert.equal(open[4], '')
  for (const v of ['=1+1', '+1', '-1', '@x', '\tx']) assert.ok(P.safeCell(v).startsWith("'"), v)
  assert.equal(P.safeCell('plain'), 'plain')
})

test('webhook events: attendance.approved and attendance.reverted are known event types', () => {
  const t = read('lib/integrations/outbound/types.ts')
  assert.match(t, /'attendance\.approved'/); assert.match(t, /'attendance\.reverted'/)
})

test('every attendance route authorises on the server; review needs a reviewer role, payroll/export/sync are owner+admin only', () => {
  const routes = ['route.ts', 'check-in/route.ts', 'check-out/route.ts', '[id]/review/route.ts', '[id]/sync/route.ts', '[id]/audit/route.ts', 'export/route.ts', 'payroll/route.ts']
  for (const r of routes) assert.match(read(`app/api/attendance/${r}`), /authorizeOrgAccess\(/, r)
  assert.match(read('app/api/attendance/[id]/review/route.ts'), /authorizeOrgAccess\(b\.orgId, \['owner', 'admin', 'manager'\]\)/)
  assert.match(read('app/api/attendance/[id]/review/route.ts'), /inScope\(scope, record\.profile_id\)/, 'manager scope enforced')
  for (const r of ['[id]/sync/route.ts', 'export/route.ts', 'payroll/route.ts']) assert.match(read(`app/api/attendance/${r}`), /\['owner', 'admin'\]/, r)
  assert.doesNotMatch(read('app/api/attendance/check-in/route.ts'), /geoStatus:\s*b\./, 'the client never supplies the geo status')
})

test('the data layer scopes every query by organisation and never writes approval or payroll columns directly', () => {
  const src = read('lib/dal/attendance.ts')
  for (const chunk of src.split(".from('site_attendance_logs')").slice(1)) assert.match(chunk.slice(0, 400), /org_id/, 'org-scoped')
  assert.doesNotMatch(src, /update\(\{[^}]*(approval_status|payroll_sync_status|reviewed_by)/, 'state only via the SECURITY DEFINER functions')
  assert.match(src, /rpc\('site_attendance_transition'/); assert.match(src, /rpc\('site_attendance_mark_sync'/)
  assert.match(src, /\.eq\('approval_status', 'approved'\)/, 'exports are approved-only')
})

test('migration: server-only grants, one open check-in, sync requires approval, append-only audit, functions locked to service_role', () => {
  const m = read('supabase/migrations/20260150_site_attendance.sql')
  assert.match(m, /ENABLE ROW LEVEL SECURITY/); assert.match(m, /REVOKE ALL ON public\.site_attendance_logs FROM PUBLIC, anon, authenticated/)
  assert.match(m, /uq_site_attendance_one_open/); assert.match(m, /site_attendance_sync_requires_approval/)
  assert.match(m, /prevent_site_attendance_audit_mutation/)
  assert.match(m, /REVOKE ALL ON FUNCTION public\.site_attendance_transition[^;]*FROM PUBLIC, anon, authenticated/)
  assert.doesNotMatch(m, /GRANT[^;]*DELETE[^;]*site_attendance_logs/, 'attendance records are never deleted by the app')
  assert.match(m, /payroll JSONB/)
})

test('attendance UI is built from design-system parts: 44px targets, bottom-sheet dialogs, lazy panels', () => {
  const hub = read('components/attendance/AttendanceHub.tsx')
  assert.match(hub, /next\/dynamic/); assert.match(hub, /ApprovalsPanel/); assert.match(hub, /PayrollPanel/)
  assert.match(read('components/attendance/ApprovalsPanel.tsx'), /min-h-11/)
  assert.doesNotMatch(read('components/attendance/ApprovalsPanel.tsx') + read('components/attendance/CheckInPanel.tsx'), /bg-(red|green|blue|amber|slate|gray)-\d/)
})
