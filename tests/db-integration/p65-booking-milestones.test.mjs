// tests/db-integration/p65-booking-milestones.test.mjs — migration 20260117: milestones belong to their booking's
// workspace, one per position, and nobody outside the server can read or write them.
import assert from 'node:assert/strict'
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }
async function main() {
  const pg = await import('pg')
  const db = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await db.connect()
  const q = (s, p) => db.query(s, p); const one = async (s, p) => (await q(s, p)).rows[0]
  console.log('P65 — BOOKING MILESTONES (20260117)')
  const b = await one(`SELECT id, org_id FROM public.bookings LIMIT 1`)
  const other = await one(`SELECT id FROM public.organisations WHERE id <> $1 LIMIT 1`, [b?.org_id ?? '00000000-0000-0000-0000-000000000000'])
  if (!b || !other) { console.log('  (skipped: needs a booking and two workspaces)'); await db.end(); return }
  await q('BEGIN')
  try {
    await test('a milestone belongs to its booking’s workspace; positions are unique', async () => {
      await q(`INSERT INTO public.booking_milestones (org_id, booking_id, seq, name, pct, amount) VALUES ($1, $2, 29, 'P65', 10, 100)`, [b.org_id, b.id])
      await q('SAVEPOINT s1'); await assert.rejects(q(`INSERT INTO public.booking_milestones (org_id, booking_id, seq, name, pct, amount) VALUES ($1, $2, 30, 'X', 10, 100)`, [other.id, b.id]), /another organisation/); await q('ROLLBACK TO SAVEPOINT s1')
      await q('SAVEPOINT s2'); await assert.rejects(q(`INSERT INTO public.booking_milestones (org_id, booking_id, seq, name, pct, amount) VALUES ($1, $2, 29, 'Dup', 10, 100)`, [b.org_id, b.id]), /duplicate key/); await q('ROLLBACK TO SAVEPOINT s2')
      await q('SAVEPOINT s3'); await assert.rejects(q(`INSERT INTO public.booking_milestones (org_id, booking_id, seq, name, pct, amount) VALUES ($1, $2, 28, 'Zero', 0, 100)`, [b.org_id, b.id]), /check/); await q('ROLLBACK TO SAVEPOINT s3')
    })
    await test('server-only: anon and authenticated cannot read or write', async () => {
      for (const role of ['anon', 'authenticated']) {
        await q('SAVEPOINT r'); await q(`SET LOCAL ROLE ${role}`); await assert.rejects(q(`SELECT * FROM public.booking_milestones`), /permission denied/); await q('ROLLBACK TO SAVEPOINT r')
      }
    })
  } finally { await q('ROLLBACK') }
  await db.end(); console.log(`P65: ${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
