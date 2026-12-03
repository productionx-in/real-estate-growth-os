// tests/db-integration/p69-pricing-cms.test.mjs — migration 20260125: saving prices makes a new version (one
// current); discount codes and automatic offers land on real invoices; an invalid or used code is refused; a voided
// invoice gives its discount back; "talk to us" plans can't be bought; a cycle priced 0 isn't offered; repeating
// discounts apply to renewals and run out; annual extra users use the plan's months; server-only tables.
import assert from 'node:assert/strict'
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }

async function main() {
  const pg = await import('pg')
  const c = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await c.connect()
  const one = async (s, p) => (await c.query(s, p)).rows[0]
  console.log('P69 — PRICING CMS (20260125)')
  const actor = await one(`SELECT id FROM public.profiles LIMIT 1`)
  if (!actor) { console.log('  (skipped: needs a profile)'); await c.end(); return }
  const tag = `p69${Date.now().toString(36)}`
  const org = (await one(`INSERT INTO public.organisations (name, slug, type) VALUES ($1, $1, 'developer') RETURNING id`, [tag])).id
  const plan = (await one(`INSERT INTO public.subscription_plans (code, name, target_org_type, tier) VALUES ($1, 'P69 plan', 'developer', $1) RETURNING id`, [`${tag}_plan`])).id
  const quotePlan = (await one(`INSERT INTO public.subscription_plans (code, name, target_org_type, tier) VALUES ($1, 'P69 quote', 'developer', $1) RETURNING id`, [`${tag}_quote`])).id
  const save = (id, v) => c.query(`SELECT public.save_plan_version($1, NULL, $2::jsonb) AS id`, [id, JSON.stringify(v)])
  const pkg = { included_seats: 5, monthly_cents: 100000, annual_cents: 1000000, seat_cents: 10000, pricing_model: 'package', annual_pricing: 'months_free', annual_value: 2, annual_seat_months: 10 }
  const discounts = []
  const disc = async (row) => { const d = await one(`INSERT INTO public.pricing_discounts (code, name, kind, percent_off, amount_off_cents, cycles, duration, duration_periods, plan_codes)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`, [row.code ?? null, row.name, row.kind ?? 'percent', row.percent ?? null, row.amount ?? null, row.cycles ?? ['monthly', 'annual'], row.duration ?? 'once', row.periods ?? null, [`${tag}_plan`]]); discounts.push(d.id); return d.id }
  const issue = (cycle, code = null) => c.query(`SELECT public.billing_issue_plan_invoice($1, $2, $3, $4, $5) AS id`, [org, `${tag}_plan`, cycle, actor.id, code])
  const inv = async (id) => one(`SELECT subtotal_cents::bigint AS sub, discount_cents::bigint AS off, discount_id, status FROM public.org_subscription_invoices WHERE id = $1`, [id])
  try {
    await test('saving prices makes a new version; exactly one is current (and the setup-fee waiver is kept)', async () => {
      await save(plan, { ...pkg, monthly_cents: 90000 }); await save(plan, pkg)
      if ((await one(`SELECT 1 AS ok FROM information_schema.columns WHERE table_name = 'subscription_plan_versions' AND column_name = 'setup_fee_waived_annual'`))?.ok) {
        const q = (await one(`SELECT id FROM public.subscription_plans WHERE id = $1`, [quotePlan])).id
        await save(q, { included_seats: 5, monthly_cents: 0, annual_cents: 0, seat_cents: 0, pricing_model: 'quote', annual_pricing: 'none', setup_fee_cents: 1500000, setup_fee_waived_annual: true })
        assert.equal((await one(`SELECT setup_fee_waived_annual AS w FROM public.subscription_plan_versions WHERE plan_id = $1 AND is_current`, [q])).w, true)
      }
      const rows = (await c.query(`SELECT version_number, is_current, base_price_monthly_cents::bigint AS m FROM public.subscription_plan_versions WHERE plan_id = $1 ORDER BY 1`, [plan])).rows
      assert.deepEqual(rows.map((r) => [r.version_number, r.is_current, Number(r.m)]), [[1, false, 90000], [2, true, 100000]])
    })
    const code20 = await disc({ code: 'P69TWENTY', name: '20% off', percent: 20 })
    await test('a code lands on the invoice: 20% off ₹1,000, recorded once', async () => {
      const i = await inv((await issue('monthly', 'p69twenty')).rows[0].id)
      assert.deepEqual([Number(i.sub), Number(i.off), i.discount_id], [80000, 20000, code20])
      assert.equal((await one(`SELECT redeemed_count FROM public.pricing_discounts WHERE id = $1`, [code20])).redeemed_count, 1)
    })
    await test('choosing again voids the unpaid invoice and gives its discount back (code still works)', async () => {
      const i = await inv((await issue('monthly', 'P69TWENTY')).rows[0].id)
      assert.equal(Number(i.off), 20000)
      assert.equal((await one(`SELECT redeemed_count FROM public.pricing_discounts WHERE id = $1`, [code20])).redeemed_count, 1)
      assert.equal((await one(`SELECT count(*)::int AS n FROM public.org_subscription_invoices WHERE org_id = $1 AND status = 'issued'`, [org])).n, 1)
    })
    await test('an unknown code is refused with a clear message', async () => {
      await assert.rejects(issue('monthly', 'NOPE123'), /discount code is not valid/)
    })
    await test('an automatic offer (no code) applies by itself; the best one wins', async () => {
      await disc({ name: 'auto 10', percent: 10 }); const best = await disc({ name: 'auto ₹300', kind: 'amount', amount: 30000 })
      const i = await inv((await issue('monthly')).rows[0].id)
      assert.deepEqual([Number(i.off), i.discount_id], [30000, best])
    })
    await test('"talk to us" plans cannot be bought; a cycle priced 0 is not offered', async () => {
      await save(quotePlan, { included_seats: 5, monthly_cents: 0, annual_cents: 0, seat_cents: 0, pricing_model: 'quote', annual_pricing: 'none' })
      await assert.rejects(c.query(`SELECT public.billing_issue_plan_invoice($1, $2, 'monthly', $3)`, [org, `${tag}_quote`, actor.id]), /no such plan/)
      await save(plan, { ...pkg, annual_cents: 0, annual_pricing: 'none' })
      await assert.rejects(issue('annual'), /not offered with annual billing/)
      await save(plan, pkg)
    })
    await test('a repeating discount applies to renewals and runs out', async () => {
      const rep = await disc({ code: 'P69REPEAT', name: 'repeat', percent: 50, duration: 'repeating', periods: 2, cycles: ['monthly'] })
      const first = await inv((await issue('monthly', 'P69REPEAT')).rows[0].id)
      assert.equal(Number(first.off), 50000)
      await c.query(`UPDATE public.org_subscriptions SET status = 'active', current_period_start = now() - interval '25 days', current_period_end = now() + interval '5 days' WHERE org_id = $1`, [org])
      const sub = await one(`SELECT discount_id, discount_periods_left FROM public.org_subscriptions WHERE org_id = $1`, [org])
      assert.deepEqual([sub.discount_id, sub.discount_periods_left], [rep, 1])
      const r1 = await inv((await c.query(`SELECT public.billing_issue_renewal_invoice($1, $2) AS id`, [org, actor.id])).rows[0].id)
      assert.equal(Number(r1.off), 50000)
      await c.query(`UPDATE public.org_subscription_invoices SET status = 'paid' WHERE org_id = $1 AND invoice_type = 'renewal'`, [org])
      const r2 = await inv((await c.query(`SELECT public.billing_issue_renewal_invoice($1, $2) AS id`, [org, actor.id])).rows[0].id)
      assert.equal(Number(r2.off), 0, 'two billing periods used up')
    })
    await test('annual extra users are charged for the contracted months (9.6 here), not a fixed 10', async () => {
      await c.query(`UPDATE public.org_subscriptions SET billing_cycle = 'annual', contracted_annual_seat_months = 9.6 WHERE org_id = $1`, [org])
      const id = (await c.query(`SELECT public.billing_issue_seat_invoice($1, 1, $2) AS id`, [org, actor.id])).rows[0].id
      assert.equal(Number((await one(`SELECT unit_price_cents::bigint AS u FROM public.org_subscription_invoices WHERE id = $1`, [id])).u), 96000)
    })
    await test('workspace provisioning stays unambiguous: at most one plan per tier and organisation type', async () => {
      // The same match provision_organisation_atomic uses (tier, exact code, or "<tier>_<org type>").
      const rows = (await c.query(`SELECT t.tier, o.typ, count(*)::int AS n
          FROM (VALUES ('free'), ('starter'), ('growth'), ('enterprise')) t(tier) CROSS JOIN (VALUES ('developer'), ('channel_partner')) o(typ)
          JOIN public.subscription_plans sp ON sp.target_org_type::text = o.typ AND sp.is_active
           AND (sp.tier = t.tier OR sp.code = t.tier OR sp.code = t.tier || '_' || o.typ)
          JOIN public.subscription_plan_versions pv ON pv.plan_id = sp.id AND pv.is_current
         GROUP BY 1, 2 HAVING count(*) > 1`)).rows
      assert.deepEqual(rows, [])
      await assert.rejects(c.query(`INSERT INTO public.subscription_plans (code, name, target_org_type, tier) VALUES ('growth', 'x', 'developer', 'x')`), /sp_code_not_reserved/)
      await assert.rejects(c.query(`INSERT INTO public.subscription_plans (code, name, target_org_type, tier) VALUES ('starter_developer', 'x', 'developer', 'x')`), /sp_code_not_reserved/)
    })
    await test('server-only: anon and authenticated cannot read pricing tables or save versions', async () => {
      for (const role of ['anon', 'authenticated']) {
        for (const t of ['pricing_discounts', 'pricing_settings', 'pricing_discount_redemptions']) {
          await c.query('BEGIN'); await c.query(`SET LOCAL ROLE ${role}`)
          await assert.rejects(c.query(`SELECT * FROM public.${t}`), /permission denied/, `${role} ${t}`)
          await c.query('ROLLBACK')
        }
        await c.query('BEGIN'); await c.query(`SET LOCAL ROLE ${role}`)
        await assert.rejects(c.query(`SELECT public.save_plan_version($1, NULL, '{}'::jsonb)`, [plan]), /permission denied/)
        await c.query('ROLLBACK')
      }
    })
  } finally {
    await c.query(`DELETE FROM public.pricing_discount_redemptions WHERE org_id = $1`, [org]).catch(() => {})
    await c.query(`DELETE FROM public.org_audit_logs WHERE org_id = $1`, [org]).catch(() => {})
    await c.query(`DELETE FROM public.org_subscription_invoices WHERE org_id = $1`, [org]).catch(() => {})
    await c.query(`DELETE FROM public.org_subscriptions WHERE org_id = $1`, [org]).catch(() => {})
    await c.query(`DELETE FROM public.pricing_discounts WHERE id = ANY($1)`, [discounts]).catch(() => {})
    await c.query(`DELETE FROM public.subscription_plan_versions WHERE plan_id = ANY($1)`, [[plan, quotePlan]]).catch(() => {})
    await c.query(`DELETE FROM public.subscription_plans WHERE id = ANY($1)`, [[plan, quotePlan]]).catch(() => {})
    await c.query(`DELETE FROM public.organisations WHERE id = $1`, [org]).catch(() => {})
    await c.end()
  }
  console.log(`P69: ${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
