// tests/db-integration/p67-partner-registration.test.mjs — migration 20260122: a partner's registration is claimed
// atomically and leaves a receipt. Two partners registering the same buyer at once: exactly one is credited, the
// other gets a conflict receipt with the earlier credit's time. A repeat by the same partner keeps the original
// credit. An expired credit can be taken. Leads and partners must be in the same workspace. Nobody outside the
// server can read receipts or call the function.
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
  console.log('P67 — PARTNER REGISTRATION RECEIPTS (20260122)')

  const org = await one(`SELECT o.id FROM public.organisations o WHERE EXISTS (SELECT 1 FROM public.projects p WHERE p.org_id = o.id) LIMIT 1`)
  const other = org && await one(`SELECT id FROM public.organisations WHERE id <> $1 LIMIT 1`, [org.id])
  if (!org || !other) { console.log('  (skipped: needs a workspace with a project and a second workspace)'); await a.end(); await b.end(); return }
  const project = (await one(`SELECT id FROM public.projects WHERE org_id = $1 LIMIT 1`, [org.id])).id
  const tag = `P67${Date.now().toString(36).toUpperCase()}`.slice(0, 12)
  const mk = async (o, n) => (await one(`INSERT INTO public.channel_partners (org_id, firm_name, contact_person, phone, status)
                                          VALUES ($1, $2, 'Test', '+919000067000', 'active') RETURNING id`, [o, `${tag} ${n}`])).id
  const cp1 = await mk(org.id, 'A'), cp2 = await mk(org.id, 'B'), cpOther = await mk(other.id, 'X')
  const newLead = async (phone) => (await one(`INSERT INTO public.leads_all (org_id, name, phone) VALUES ($1, $2, $3) RETURNING id`, [org.id, `${tag} buyer`, phone])).id
  const lead = await newLead('+919000067001')
  const leads = [lead]
  const claim = (c, partner, days = 45, l = lead, o = org.id, proj = project) =>
    c.query(`SELECT * FROM public.claim_partner_attribution($1, $2, $3, $4, 'registration_link', $5, true, 'Asha', '7001')`, [o, l, partner, days, proj])
  try {
    await test('two partners registering the same buyer at once: exactly one is credited', async () => {
      const [r1, r2] = await Promise.all([claim(a, cp1), claim(b, cp2)])
      const outcomes = [r1.rows[0].outcome, r2.rows[0].outcome].sort()
      assert.deepEqual(outcomes, ['conflict', 'credited'])
      const won = await one(`SELECT channel_partner_id, source, project_id FROM public.lead_partner_attributions WHERE lead_id = $1`, [lead])
      assert.equal(won.source, 'registration_link'); assert.equal(won.project_id, project)
      const loser = r1.rows[0].outcome === 'conflict' ? r1.rows[0] : r2.rows[0]
      assert.equal(loser.locked_until, null, 'a conflict does not reveal the other credit’s end date')
      assert.ok(loser.credited_at, 'but says when the earlier registration was made')
      assert.match(loser.receipt_number, /^RR-\d{8}-[A-Z0-9]{6}$/)
    })
    const winner = (await one(`SELECT channel_partner_id FROM public.lead_partner_attributions WHERE lead_id = $1`, [lead])).channel_partner_id
    const loserId = winner === cp1 ? cp2 : cp1
    await test('every attempt leaves a receipt; the conflict one records the earlier credit time', async () => {
      const rows = (await a.query(`SELECT channel_partner_id, outcome, earlier_credit_at, locked_until, phone_last4 FROM public.partner_registration_receipts WHERE lead_id = $1`, [lead])).rows
      assert.equal(rows.length, 2)
      const c = rows.find((r) => r.outcome === 'conflict')
      assert.equal(c.channel_partner_id, loserId); assert.ok(c.earlier_credit_at); assert.equal(c.locked_until, null); assert.equal(c.phone_last4, '7001')
    })
    await test('a repeat by the credited partner keeps the original credit (no extension)', async () => {
      const before = await one(`SELECT locked_until, created_at FROM public.lead_partner_attributions WHERE lead_id = $1`, [lead])
      const r = (await claim(a, winner, 90)).rows[0]
      assert.equal(r.outcome, 'already_yours')
      const after = await one(`SELECT locked_until, created_at FROM public.lead_partner_attributions WHERE lead_id = $1`, [lead])
      assert.deepEqual(after, before)
    })
    await test('same buyer, new lead record (intake kept a repeat enquiry): the other partner still gets a conflict', async () => {
      const again = await newLead('+919000067001'); leads.push(again)
      const r = (await claim(a, loserId, 45, again)).rows[0]
      assert.equal(r.outcome, 'conflict')
      assert.equal((await one(`SELECT count(*)::int AS n FROM public.lead_partner_attributions WHERE lead_id = $1`, [again])).n, 0)
      const blank = (await claim(a, loserId, 45, again, org.id, null)).rows[0]
      assert.equal(blank.outcome, 'conflict', 'no project on either side counts as the same buyer')
    })
    await test('same buyer, new lead record, same partner: already theirs, and the new record carries the same credit', async () => {
      const again = await newLead('+91 9000067001'.replace(' ', '')); leads.push(again)
      const held = await one(`SELECT locked_until, created_at FROM public.lead_partner_attributions WHERE lead_id = $1`, [lead])
      const r = (await claim(a, winner, 45, again)).rows[0]
      assert.equal(r.outcome, 'already_yours')
      const copy = await one(`SELECT channel_partner_id, locked_until, created_at FROM public.lead_partner_attributions WHERE lead_id = $1`, [again])
      assert.deepEqual(copy, { channel_partner_id: winner, ...held })
    })
    await test('two partners, two lead records for the same new buyer, at the same moment: exactly one is credited', async () => {
      const x = await newLead('+919000067002'), y = await newLead('+919000067002'); leads.push(x, y)
      const [r1, r2] = await Promise.all([claim(a, cp1, 45, x), claim(b, cp2, 45, y)])
      assert.deepEqual([r1.rows[0].outcome, r2.rows[0].outcome].sort(), ['conflict', 'credited'])
    })
    await test('a different project is a separate registration', async () => {
      const p2 = (await one(`INSERT INTO public.projects (org_id, name, slug, category) SELECT org_id, $2, lower($2), category FROM public.projects WHERE id = $1 RETURNING id`, [project, `${tag}-p2`])).id
      try {
        const z = await newLead('+919000067001'); leads.push(z)
        const r = (await claim(a, loserId, 45, z, org.id, p2)).rows[0]
        assert.equal(r.outcome, 'credited')
      } finally {
        await a.query(`DELETE FROM public.partner_registration_receipts WHERE project_id = $1`, [p2]).catch(() => {})
        await a.query(`UPDATE public.lead_partner_attributions SET project_id = NULL WHERE project_id = $1`, [p2]).catch(() => {})
        await a.query(`DELETE FROM public.projects WHERE id = $1`, [p2]).catch(() => {})
      }
    })
    await test('the window is clamped to 7–180 days', async () => {
      await a.query(`UPDATE public.lead_partner_attributions SET locked_until = now() - interval '1 minute' WHERE lead_id = ANY($1)`, [leads])
      const r = (await claim(a, loserId, 999)).rows[0]
      assert.equal(r.outcome, 'credited', 'an expired credit can be taken')
      const days = (await one(`SELECT extract(day FROM locked_until - created_at)::int AS d FROM public.lead_partner_attributions WHERE lead_id = $1`, [lead])).d
      assert.equal(days, 180)
    })
    await test('lead and partner must be in the same workspace', async () => {
      await assert.rejects(claim(a, cpOther), /partner not active in workspace/)
      await assert.rejects(claim(a, cp1, 45, lead, other.id), /lead not in workspace/)
    })
    await test('a suspended partner cannot claim', async () => {
      await a.query(`UPDATE public.channel_partners SET status = 'suspended' WHERE id = $1`, [cp2])
      await assert.rejects(claim(a, cp2), /partner not active/)
    })
    await test('server-only: anon and authenticated cannot read receipts or call the function', async () => {
      for (const role of ['anon', 'authenticated']) {
        await a.query('BEGIN'); await a.query(`SET LOCAL ROLE ${role}`)
        await assert.rejects(a.query(`SELECT * FROM public.partner_registration_receipts`), /permission denied/)
        await a.query('ROLLBACK')
        await a.query('BEGIN'); await a.query(`SET LOCAL ROLE ${role}`)
        await assert.rejects(claim(a, cp1), /permission denied/)
        await a.query('ROLLBACK')
      }
    })
  } finally {
    await a.query(`DELETE FROM public.partner_registration_receipts WHERE lead_id = ANY($1)`, [leads]).catch(() => {})
    await a.query(`DELETE FROM public.leads_all WHERE id = ANY($1)`, [leads]).catch(() => {})
    await a.query(`DELETE FROM public.channel_partners WHERE id = ANY($1)`, [[cp1, cp2, cpOther]]).catch(() => {})
    await a.end(); await b.end()
  }
  console.log(`P67: ${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
