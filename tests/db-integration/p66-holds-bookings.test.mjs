// tests/db-integration/p66-holds-bookings.test.mjs — migration 20260120: holds and bookings are records, and every
// count agrees. Two people racing to hold the same unit: exactly one wins. Holding/booking needs a buyer in the same
// workspace; a plain status change can't move a unit to On Hold or Booked; leaving a state closes its record; the
// unit, its booking and the lead always match; nobody outside the server can read the hold records.
import assert from 'node:assert/strict'
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }

async function main() {
  const pg = await import('pg')
  const Client = (pg.default || pg).Client
  const a = new Client({ connectionString: DATABASE_URL }); await a.connect()
  const b = new Client({ connectionString: DATABASE_URL }); await b.connect()
  const one = async (s, p) => (await a.query(s, p)).rows[0]
  console.log('P66 — HOLDS & BOOKINGS, ONE SOURCE OF TRUTH (20260120)')

  const m = await one(`SELECT m.org_id, m.profile_id FROM public.org_members m JOIN public.projects p ON p.org_id = m.org_id
                        WHERE m.status = 'active' AND m.role IN ('owner', 'admin', 'manager') LIMIT 1`)
  const ro = m && await one(`SELECT profile_id FROM public.org_members WHERE org_id = $1 AND role = 'readonly' AND status = 'active' LIMIT 1`, [m.org_id])
  const other = m && await one(`SELECT o.id, (SELECT l.id FROM public.leads_all l WHERE l.org_id = o.id LIMIT 1) AS lead FROM public.organisations o WHERE o.id <> $1 LIMIT 1`, [m.org_id])
  if (!m || !other) { console.log('  (skipped: needs a workspace with a project and a manager, and a second workspace)'); await a.end(); await b.end(); return }
  const proj = await one(`SELECT id, category FROM public.projects WHERE org_id = $1 AND category <> 'mixed_use' LIMIT 1`, [m.org_id]) ?? await one(`SELECT id, 'apartments' AS category FROM public.projects WHERE org_id = $1 LIMIT 1`, [m.org_id])
  const project = proj.id
  const tag = `P66-${Date.now().toString(36)}`
  const unit = (await one(`INSERT INTO public.inventory_items (org_id, project_id, unit_number, category, area_value, total_price, status)
                            VALUES ($1, $2, $3, $4, 200, 4000000, 'available') RETURNING id`, [m.org_id, project, tag, proj.category])).id
  const lead1 = (await one(`INSERT INTO public.leads_all (org_id, name, phone) VALUES ($1, $2, '+919000066001') RETURNING id`, [m.org_id, `${tag} A`])).id
  const lead2 = (await one(`INSERT INTO public.leads_all (org_id, name, phone) VALUES ($1, $2, '+919000066002') RETURNING id`, [m.org_id, `${tag} B`])).id
  try {
    await test('a plain status change cannot put a unit On Hold or Booked', async () => {
      for (const st of ['on_hold', 'booked']) {
        await assert.rejects(a.query(`SELECT * FROM public.transition_inventory_status_atomic($1, 'available', $2, $3, 'x')`, [unit, st, m.profile_id]), /hold_unit_atomic or book_unit_atomic/)
      }
    })
    await test('a hold needs a buyer in the same workspace, and a member who may sell', async () => {
      await assert.rejects(a.query(`SELECT * FROM public.hold_unit_atomic($1, NULL, $2)`, [unit, m.profile_id]), /choose the buyer/)
      if (other.lead) await assert.rejects(a.query(`SELECT * FROM public.hold_unit_atomic($1, $2, $3)`, [unit, other.lead, m.profile_id]), /choose the buyer/)
      if (ro) await assert.rejects(a.query(`SELECT * FROM public.hold_unit_atomic($1, $2, $3)`, [unit, lead1, ro.profile_id]), /cannot hold/)
    })
    await test('two people holding the same unit at once: exactly one wins', async () => {
      const results = await Promise.allSettled([
        a.query(`SELECT * FROM public.hold_unit_atomic($1, $2, $3)`, [unit, lead1, m.profile_id]),
        b.query(`SELECT * FROM public.hold_unit_atomic($1, $2, $3)`, [unit, lead2, m.profile_id]),
      ])
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, 'one hold')
      const row = await one(`SELECT i.status, i.held_until > now() AS future, (SELECT count(*)::int FROM public.unit_holds h WHERE h.inventory_id = i.id AND h.status = 'active') AS active
                               FROM public.inventory_items i WHERE i.id = $1`, [unit])
      assert.deepEqual(row, { status: 'on_hold', future: true, active: 1 })
    })
    const holder = (await one(`SELECT lead_id FROM public.unit_holds WHERE inventory_id = $1 AND status = 'active'`, [unit])).lead_id
    const notHolder = holder === lead1 ? lead2 : lead1
    await test('a held unit can only be booked for the buyer it is held for', async () => {
      await assert.rejects(a.query(`SELECT * FROM public.book_unit_atomic($1, $2, $3, 4000000)`, [unit, notHolder, m.profile_id]), /on hold for another buyer/)
    })
    await test('booking creates the record and moves the unit, hold and lead together', async () => {
      const bk = await one(`SELECT * FROM public.book_unit_atomic($1, $2, $3, 4000000, 0, 100000, 'UTR-P66')`, [unit, holder, m.profile_id])
      assert.equal(bk.status, 'confirmed'); assert.equal(bk.approved_by, m.profile_id); assert.equal(bk.token_reference, 'UTR-P66'); assert.match(bk.booking_number, /^BK-\d{8}-\d{6}$/)
      const s = await one(`SELECT i.status AS unit, (SELECT status FROM public.unit_holds WHERE inventory_id = i.id ORDER BY created_at DESC LIMIT 1) AS hold,
                                  (SELECT status::text FROM public.leads_all WHERE id = $2) AS lead,
                                  (SELECT count(*)::int FROM public.bookings WHERE inventory_id = i.id AND status IN ('confirmed','agreement_signed','registered')) AS live
                             FROM public.inventory_items i WHERE i.id = $1`, [unit, holder])
      assert.deepEqual(s, { unit: 'booked', hold: 'converted', lead: 'booked', live: 1 })
      await assert.rejects(a.query(`SELECT * FROM public.book_unit_atomic($1, $2, $3, 1)`, [unit, holder, m.profile_id]), /can't be booked/)
    })
    await test('booked units always have exactly one live booking (Home = Projects = Analytics)', async () => {
      const r = await one(`SELECT
          (SELECT count(*)::int FROM public.inventory_items WHERE org_id = $1 AND status IN ('booked', 'sold')) AS units,
          (SELECT count(*)::int FROM public.bookings WHERE org_id = $1 AND status IN ('confirmed', 'agreement_signed', 'registered')) AS bookings`, [m.org_id])
      assert.equal(r.units, r.bookings)
    })
    await test('cancelling (back to Available) closes the booking', async () => {
      await a.query(`SELECT * FROM public.transition_inventory_status_atomic($1, 'booked', 'available', $2, 'P66 cancel')`, [unit, m.profile_id])
      assert.equal((await one(`SELECT status FROM public.bookings WHERE inventory_id = $1 ORDER BY created_at DESC LIMIT 1`, [unit])).status, 'cancelled')
    })
    await test('an expired hold releases the unit and closes its record', async () => {
      await a.query(`SELECT * FROM public.hold_unit_atomic($1, $2, $3, 1)`, [unit, lead1, m.profile_id])
      await a.query(`UPDATE public.inventory_items SET held_until = now() - interval '1 minute' WHERE id = $1`, [unit])
      await a.query(`SELECT public.release_expired_holds()`)
      const r = await one(`SELECT i.status, (SELECT status FROM public.unit_holds WHERE inventory_id = i.id ORDER BY created_at DESC LIMIT 1) AS hold FROM public.inventory_items i WHERE i.id = $1`, [unit])
      assert.deepEqual(r, { status: 'available', hold: 'expired' })
    })
    await test('reconcile gives a status-only Booked unit its booking (no performance revenue)', async () => {
      await a.query(`UPDATE public.inventory_items SET status = 'booked' WHERE id = $1`, [unit])
      const res = await one(`SELECT public.reconcile_unit_records($1) AS r`, [m.org_id])
      assert.ok(res.r.bookings >= 1)
      const bk = await one(`SELECT source, status, total_amount::numeric AS total FROM public.bookings WHERE inventory_id = $1 AND status <> 'cancelled'`, [unit])
      assert.deepEqual({ source: bk.source, status: bk.status, total: Number(bk.total) }, { source: 'reconciled', status: 'confirmed', total: 4000000 })
      const ev = await one(`SELECT count(*)::int AS n FROM public.performance_events WHERE dedupe_key LIKE 'revenue:' || (SELECT id FROM public.bookings WHERE inventory_id = $1 AND source = 'reconciled')::text || ':%'`, [unit])
      assert.equal(ev.n, 0)
    })
    await test('server-only: anon and authenticated cannot read holds or call the functions', async () => {
      for (const role of ['anon', 'authenticated']) {
        await a.query('BEGIN'); await a.query(`SET LOCAL ROLE ${role}`)
        await assert.rejects(a.query(`SELECT * FROM public.unit_holds`), /permission denied/)
        await a.query('ROLLBACK')
        await a.query('BEGIN'); await a.query(`SET LOCAL ROLE ${role}`)
        await assert.rejects(a.query(`SELECT public.hold_unit_atomic($1, $2, $3)`, [unit, lead1, m.profile_id]), /permission denied/)
        await a.query('ROLLBACK')
      }
    })
  } finally {
    await a.query(`DELETE FROM public.bookings WHERE inventory_id = $1`, [unit]).catch(() => {})
    await a.query(`DELETE FROM public.unit_holds WHERE inventory_id = $1`, [unit]).catch(() => {})
    await a.query(`DELETE FROM public.inventory_status_history WHERE inventory_id = $1`, [unit]).catch(() => {})
    await a.query(`DELETE FROM public.inventory_items WHERE id = $1`, [unit]).catch(() => {})
    await a.query(`DELETE FROM public.leads_all WHERE id = ANY($1)`, [[lead1, lead2]]).catch(() => {})
    await a.end(); await b.end()
  }
  console.log(`P66: ${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
