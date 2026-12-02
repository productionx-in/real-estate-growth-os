// tests/db-integration/p64-spatial-map.test.mjs — migration 20260115 against the local Supabase stack: lead↔unit
// links, partner share codes, 45-day attributions and per-buyer map shares are server-only; the first open of a
// buyer's map link notes it on the lead and alerts the rep once; later opens only count; expired links do nothing.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }

async function main() {
  const pg = await import('pg')
  const db = new (pg.default || pg).Client({ connectionString: DATABASE_URL }); await db.connect()
  const q = (s, p) => db.query(s, p)
  const one = async (s, p) => (await q(s, p)).rows[0]
  console.log('P64 — SPATIAL MAP (20260115)')
  const m = await one(`SELECT m.org_id, m.profile_id FROM public.org_members m JOIN public.profiles p ON p.id = m.profile_id WHERE m.status = 'active' AND m.role IN ('sales_exec', 'manager') ORDER BY m.role DESC LIMIT 1`)
  assert.ok(m, 'needs one active member in the local database')
  const project = await one(`INSERT INTO public.projects (org_id, name, slug, category, type, status) VALUES ($1, 'P64 map', $2, 'plotted_developments', 'residential', 'launched') RETURNING id`, [m.org_id, `p64-${crypto.randomUUID().slice(0, 8)}`])
  const unit = await one(`INSERT INTO public.inventory_items (org_id, project_id, unit_number, category, status, area_value, area_unit) VALUES ($1, $2, 'P64-1', 'plotted_developments', 'available', 1800, 'sqft') RETURNING id`, [m.org_id, project.id])
  const lead = await one(`INSERT INTO public.leads_all (org_id, name, phone, source, status, assigned_to) VALUES ($1, 'P64 Buyer', '+919000064064', 'website', 'new', $2) RETURNING id`, [m.org_id, m.profile_id])
  await q(`INSERT INTO public.project_addons (org_id, project_id, addon, status, activated_at) VALUES ($1, $2, 'plot_maps', 'active', now())`, [m.org_id, project.id])
  const layout = await one(`INSERT INTO public.plot_layouts (org_id, project_id, name, view_box, geometry, status, share_enabled, share_token) VALUES ($1, $2, 'P64 layout', '0 0 100 100', '{"shapes":[],"labels":[]}', 'published', true, $3) RETURNING id`, [m.org_id, project.id, crypto.randomBytes(32).toString('base64url')])

  await test('server-only: anon and authenticated can neither read nor write the new tables or call the view function', async () => {
    for (const role of ['anon', 'authenticated']) {
      for (const t of ['lead_unit_links', 'lead_partner_attributions', 'lead_map_shares']) {
        await q('BEGIN'); try { await q(`SET LOCAL ROLE ${role}`); await assert.rejects(q(`SELECT * FROM public.${t}`), /permission denied/) } finally { await q('ROLLBACK') }
      }
      await q('BEGIN'); try { await q(`SET LOCAL ROLE ${role}`); await assert.rejects(q(`SELECT public.record_map_share_view('x')`), /permission denied/) } finally { await q('ROLLBACK') }
    }
  })

  let cpId = null
  await test('a lead links to a unit once; partner share codes are uppercase and unique', async () => {
    await q(`INSERT INTO public.lead_unit_links (lead_id, unit_id, org_id) VALUES ($1, $2, $3)`, [lead.id, unit.id, m.org_id])
    await q('BEGIN'); try { await assert.rejects(q(`INSERT INTO public.lead_unit_links (lead_id, unit_id, org_id) VALUES ($1, $2, $3)`, [lead.id, unit.id, m.org_id]), /duplicate key/) } finally { await q('ROLLBACK') }
    const cp = await one(`INSERT INTO public.channel_partners (org_id, firm_name, contact_person, phone) VALUES ($1, 'P64 Realty', 'Broker', '+919000064065') RETURNING id`, [m.org_id])
    await q('BEGIN'); try { await assert.rejects(q(`UPDATE public.channel_partners SET share_code = 'bad code' WHERE id = $1`, [cp.id]), /check/) } finally { await q('ROLLBACK') }
    cpId = cp.id
    await q(`UPDATE public.channel_partners SET share_code = $2 WHERE id = $1`, [cp.id, 'P64' + crypto.randomBytes(3).toString('hex').toUpperCase()])
    await q(`INSERT INTO public.lead_partner_attributions (lead_id, org_id, channel_partner_id, locked_until) VALUES ($1, $2, $3, now() + interval '45 days')`, [lead.id, m.org_id, cp.id])
  })

  await test('the first open of a buyer’s map notes it and alerts the rep once; later opens only count; expired links do nothing', async () => {
    const token = crypto.randomBytes(32).toString('base64url')
    await q(`INSERT INTO public.lead_map_shares (org_id, lead_id, layout_id, share_token, created_by) VALUES ($1, $2, $3, $4, $5)`, [m.org_id, lead.id, layout.id, token, m.profile_id])
    const r1 = await one(`SELECT * FROM public.record_map_share_view($1)`, [token])
    assert.equal(r1.lead_id, lead.id)
    await q(`SELECT * FROM public.record_map_share_view($1)`, [token])
    const share = await one(`SELECT view_count, first_viewed_at FROM public.lead_map_shares WHERE share_token = $1`, [token])
    assert.equal(share.view_count, 2); assert.ok(share.first_viewed_at)
    assert.equal((await one(`SELECT count(*)::int n FROM public.lead_activities WHERE lead_id = $1 AND metadata->>'event' = 'map_viewed'`, [lead.id])).n, 1)
    assert.equal((await one(`SELECT count(*)::int n FROM public.notifications WHERE lead_id = $1 AND dedupe_key LIKE 'mapview:%'`, [lead.id])).n, 1)
    const old = crypto.randomBytes(32).toString('base64url')
    await q(`INSERT INTO public.lead_map_shares (org_id, lead_id, layout_id, share_token, expires_at) VALUES ($1, $2, $3, $4, now() - interval '1 day')`, [m.org_id, lead.id, layout.id, old])
    assert.equal((await q(`SELECT * FROM public.record_map_share_view($1)`, [old])).rows.length, 0)
  })

  await q(`DELETE FROM public.projects WHERE id = $1`, [project.id]).catch(() => {})
  await q(`DELETE FROM public.leads_all WHERE id = $1`, [lead.id]).catch(() => {})
  if (cpId) await q(`DELETE FROM public.channel_partners WHERE id = $1`, [cpId]).catch(() => {})
  await db.end()
  console.log(`P64: ${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
